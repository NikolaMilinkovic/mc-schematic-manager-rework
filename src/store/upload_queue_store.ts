import { create } from 'zustand';
import { getAuthCredential } from '../lib/auth';
import { useLibraryStore } from './library_store';
import { useUserStore } from './user_store';
import type { Schematic } from './schematic_store';
import type { Collection } from '../pages/upload_schematics/components/collectionsPicker/CollectionsPicker';
import type { PreparedBatchUpload } from '../lib/schematicBatchUpload';
import { popupMessage } from '../lib/popupMessage';

export type UploadStatus = 'queued' | 'running' | 'retry' | 'uploaded' | 'failed' | 'unconfirmed' | 'canceled';
export type UploadJob = {
  id: string; batchId: string; filename: string; status: UploadStatus; attempt: number; executionId: string;
  stage: string; retryAt?: number; error?: string; warnings?: string[]; schematic?: Schematic; stopRequested?: boolean;
  code?: string; phase?: string; httpStatus?: number; retryable?: boolean; retryNotBefore?: number; fingerprint?: string; savedId?: string; deleted?: boolean;
};
export type UploadWork = { id: string; jobId: string; cycle: number; mode: 'initial' | 'manual'; attempts: number; settled: boolean };
export type UploadBatch = { id: string; cycle: number; collections: Collection[]; projectId?: string | null; notified: boolean; reviewed?: boolean };
export type UploadRuntime = { file: File; prepared?: PreparedBatchUpload; savedId?: string; uncertain?: boolean; controller?: AbortController; executing?: boolean; fingerprint?: Promise<string> };
export type UploadResult = { schematic?: Schematic; error?: string; warnings?: string[]; prepared?: PreparedBatchUpload; savedId?: string; unconfirmed?: boolean; retryAfterMs?: number; retryable?: boolean; code?: string; phase?: string; httpStatus?: number };
type QueueState = {
  jobs: UploadJob[]; batches: UploadBatch[]; work: UploadWork[]; activeId: string | null; cycle: number;
  panelOpen: boolean; reviewId: string | null; version: number; reviewContract: number; maxFileBytes: number;
  committingBatchId: string | null; lockedBatches: string[];
};
export const useUploadQueueStore = create<QueueState>(() => ({ jobs: [], batches: [], work: [], activeId: null, cycle: 0,
  panelOpen: false, reviewId: null, version: 0, reviewContract: 0, maxFileBytes: 10 * 1024 * 1024, committingBatchId: null, lockedBatches: [] }));
const runtimes = new Map<string, UploadRuntime>();
const retained = new Map<string, UploadRuntime>();
let scope: string | null = null;
let blockedScope: string | null = null;
let nextId = 0;
export const uploadTerminal = (job: UploadJob) => !['queued', 'running', 'retry'].includes(job.status);
function identity() {
  const user = useUserStore.getState();
  return user.activeUser && getAuthCredential() ? JSON.stringify([user.sessionEpoch, user.activeUser._id, user.activeUser.role, user.activeUser.parent_user_id, getAuthCredential()]) : null;
}
export function uploadScopeCurrent() { return scope !== null && scope === identity() && scope !== blockedScope; }
export function synchronizeUploadScope() {
  const current = identity();
  if (scope !== current) { invalidateUploadQueue(false); scope = current; }
  return uploadScopeCurrent();
}
export function invalidateUploadQueue(block = true) {
  if (typeof window !== 'undefined') window.dispatchEvent?.(new Event('upload-operations-invalidated'));
  if (block) blockedScope = identity();
  for (const runtime of runtimes.values()) runtime.controller?.abort();
  runtimes.clear(); retained.clear();
  useUploadQueueStore.setState(state => ({ jobs: [], batches: [], work: [], activeId: null, panelOpen: false, reviewId: null,
    reviewContract: 0, committingBatchId: null, lockedBatches: [], version: state.version + 1 }));
  if (!block) scope = null;
}
function preparedBytes(runtime: UploadRuntime) {
  let bytes = 0;
  for (const value of runtime.prepared?.form.values() ?? []) bytes += typeof value === 'string' ? value.length * 2 : value === runtime.file ? 0 : value.size;
  return bytes;
}
function retain(id: string, runtime: UploadRuntime) {
  retained.set(id, { file: runtime.file, prepared: runtime.prepared, savedId: runtime.savedId, uncertain: runtime.uncertain });
  let bytes = [...retained.values()].reduce((total, item) => total + preparedBytes(item), 0);
  for (const item of retained.values()) {
    if (bytes <= 32 * 1024 * 1024) break;
    bytes -= preparedBytes(item); item.prepared = undefined;
  }
}
export function enqueueUploadBatch(files: File[], collections: Collection[], projectId?: string | null): boolean {
  if (!synchronizeUploadScope()) return false;
  const state = useUploadQueueStore.getState();
  const live = [...runtimes.values(), ...retained.values()];
  if (live.length + files.length > 200 || [...live.map(item => item.file), ...files].reduce((bytes, file) => bytes + file.size, 0) > 256 * 1024 * 1024) {
    popupMessage('Upload queue is full (200 files or 256 MiB). Finish or dismiss reviews to release space.', 'error', { position: 'bottom-right' }); return false;
  }
  if (!files.length) return false;
  const cycle = state.work.some(work => !work.settled) ? state.cycle : state.cycle + 1;
  const batchId = 'batch-' + ++nextId;
  const work: UploadWork[] = [];
  const jobs = files.map(file => {
    const id = 'upload-' + ++nextId, executionId = 'work-' + ++nextId;
    runtimes.set(id, { file });
    work.push({ id: executionId, jobId: id, cycle, mode: 'initial', attempts: 0, settled: false });
    return { id, batchId, executionId, filename: file.name, status: 'queued' as const, attempt: 0, stage: 'Queued' };
  });
  useUploadQueueStore.setState({ cycle, jobs: [...state.jobs, ...jobs], work: [...state.work, ...work], batches: [...state.batches, {
    id: batchId, cycle, collections: collections.map(collection => ({ ...collection })), ...(projectId !== undefined ? { projectId } : {}), notified: false,
  }] });
  popupMessage(files.length + ' files queued for upload.', 'info', { position: 'bottom-right', toastId: 'upload-queued-' + batchId }); return true;
}
export function claimUpload(): UploadJob | null {
  if (!synchronizeUploadScope()) return null;
  const state = useUploadQueueStore.getState();
  if (state.activeId) return null;
  const work = state.work.find(item => !item.settled);
  const job = work && state.jobs.find(item => item.id === work.jobId && item.executionId === work.id);
  if (!job || (job.retryAt ?? 0) > Date.now()) return null;
  const runtime = runtimes.get(job.id);
  if (!runtime) return null;
  const claimed: UploadJob = { ...job, status: 'running', attempt: job.attempt + 1, stage: 'Preparing preview', retryAt: undefined };
  runtime.controller = new AbortController(); runtime.executing = false;
  useUploadQueueStore.setState({ activeId: job.id, jobs: state.jobs.map(item => item.id === job.id ? claimed : item),
    work: state.work.map(item => item.id === job.executionId ? { ...item, attempts: item.attempts + 1 } : item) });
  return claimed;
}
export function startUploadExecution(id: string, attempt: number) {
  const state = useUploadQueueStore.getState(), job = state.jobs.find(item => item.id === id), runtime = runtimes.get(id);
  if (!job || job.attempt !== attempt || job.status !== 'running' || state.activeId !== id || !runtime || runtime.executing || !uploadScopeCurrent()) return false;
  runtime.executing = true; return true;
}
export function uploadRuntime(id: string) { return runtimes.get(id); }
export function hasUploadSource(id: string) { return retained.has(id); }
export async function fingerprintUpload(id: string, attempt: number) {
  const runtime = runtimes.get(id), state = useUploadQueueStore.getState();
  const job = state.jobs.find(item => item.id === id);
  if (!runtime || !job || job.attempt !== attempt || job.fingerprint) return;
  runtime.fingerprint ??= runtime.file.arrayBuffer().then(bytes => crypto.subtle.digest('SHA-256', bytes)).then(digest => [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join(''));
  const fingerprint = await runtime.fingerprint;
  if (state.version !== useUploadQueueStore.getState().version || useUploadQueueStore.getState().jobs.find(item => item.id === id)?.attempt !== attempt || !uploadScopeCurrent()) return;
  useUploadQueueStore.setState(current => ({ jobs: current.jobs.map(item => item.id === id ? { ...item, fingerprint } : item) }));
}
export function setUploadStage(id: string, attempt: number, stage: string) {
  if (!uploadScopeCurrent()) return;
  useUploadQueueStore.setState(state => ({ jobs: state.jobs.map(job => job.id === id && job.attempt === attempt && job.status === 'running' ? { ...job, stage } : job) }));
}
export function finishUpload(id: string, attempt: number, result: UploadResult) {
  if (!uploadScopeCurrent()) return;
  const state = useUploadQueueStore.getState(), job = state.jobs.find(item => item.id === id), runtime = runtimes.get(id);
  const work = state.work.find(item => item.id === job?.executionId && !item.settled);
  if (!job || !work || !runtime || state.activeId !== id || job.attempt !== attempt || job.status !== 'running') return;
  runtime.controller?.abort();
  runtime.uncertain = Boolean(runtime.uncertain || result.unconfirmed);
  runtime.prepared = result.prepared ?? runtime.prepared; runtime.savedId = result.savedId ?? runtime.savedId;
  const retryNotBefore = Date.now() + Math.max(0, result.retryAfterMs ?? 2000);
  const failure = { code: result.code, phase: result.phase, httpStatus: result.httpStatus, retryable: result.retryable !== false, retryNotBefore, savedId: runtime.savedId };
  const retry = Boolean(result.error && result.retryable !== false && work.mode === 'initial' && work.attempts < 2 && !job.stopRequested);
  let next: UploadJob;
  if (retry) next = { ...job, ...failure, status: 'retry', stage: 'Waiting before retry', error: result.error, retryAt: retryNotBefore };
  else {
    const uncertain = !result.schematic && runtime.uncertain;
    next = { ...job, ...failure, status: result.schematic ? 'uploaded' : uncertain ? 'unconfirmed' : 'failed', stage: 'Finished',
      schematic: result.schematic, warnings: result.warnings, error: uncertain ? 'Upload not confirmed. Check Library. ' + (result.error ?? '') : result.error };
    if (!result.schematic && result.retryable !== false) retain(id, runtime);
    runtimes.delete(id);
  }
  useUploadQueueStore.setState({ activeId: null, jobs: state.jobs.map(item => item.id === id ? next : item),
    work: state.work.map(item => item.id === work.id ? { ...item, settled: !retry } : item) });
  if (result.schematic && typeof window !== 'undefined') window.dispatchEvent(new Event('upload-work-saved'));
}
export function stopPendingUploads() {
  const state = useUploadQueueStore.getState();
  const canceled = new Set<string>();
  const jobs = state.jobs.map(job => {
    if (job.status === 'running') return { ...job, stopRequested: true };
    if (job.status !== 'queued' && job.status !== 'retry') return job;
    const runtime = runtimes.get(job.id);
    if (runtime) retain(job.id, runtime);
    runtimes.delete(job.id); canceled.add(job.executionId);
    return { ...job, status: 'canceled' as const, stage: 'Not processed', retryAt: undefined, retryable: true };
  });
  useUploadQueueStore.setState({ jobs, work: state.work.map(item => canceled.has(item.id) ? { ...item, settled: true } : item) });
}
export async function retryUploadJob(id: string, file?: File, acknowledgeUnknown = false): Promise<string | null> {
  if (!synchronizeUploadScope()) return 'Your session changed.';
  const before = useUploadQueueStore.getState(), job = before.jobs.find(item => item.id === id);
  if (!job || !uploadTerminal(job) || job.schematic || job.retryable === false) return 'This item cannot be retried.';
  if (!(useUserStore.getState().activeUser?.permissions as { schematic?: { edit_schematic?: boolean } })?.schematic?.edit_schematic) return 'You do not have permission to upload schematics.';
  if (before.committingBatchId === job.batchId) return 'Finish is still processing this batch.';
  if (job.status === 'unconfirmed' && !job.savedId && !acknowledgeUnknown) return 'Check Library before retrying an unconfirmed upload.';
  let source = retained.get(id);
  if (file) {
    if (!/\.(schem|schematic|zip)$/i.test(file.name) || file.size > before.maxFileBytes) return 'Choose a valid schematic within the upload size limit.';
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const fingerprint = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
    if (!job.fingerprint || job.fingerprint !== fingerprint) return 'This is a different file. Start a new upload for it.';
    const live = [...runtimes.values(), ...retained.values()].filter(item => item !== source);
    if (live.length >= 200 || live.reduce((bytes, item) => bytes + item.file.size, 0) + file.size > 256 * 1024 * 1024) return 'Upload queue is full. Finish another review first.';
    source = { file, savedId: job.savedId, uncertain: job.status === 'unconfirmed' };
  }
  if (!source) return 'Choose the original file to retry.';
  const current = useUploadQueueStore.getState();
  if (current.version !== before.version || current.jobs.find(item => item.id === id) !== job || !uploadScopeCurrent()) return 'This item changed. Try again.';
  const cycle = current.work.some(item => !item.settled) ? current.cycle : current.cycle + 1, executionId = 'work-' + ++nextId;
  retained.delete(id); runtimes.set(id, source);
  useUploadQueueStore.setState({ cycle, jobs: current.jobs.map(item => item.id === id ? { ...item, executionId, status: 'queued', stage: (item.retryNotBefore ?? 0) > Date.now() ? 'Waiting before retry' : 'Queued for retry', retryAt: item.retryNotBefore, stopRequested: false } : item),
    work: [...current.work, { id: executionId, jobId: id, cycle, mode: 'manual', attempts: 0, settled: false }] });
  return null;
}
export function releaseUploadSources(batchId: string) {
  for (const job of useUploadQueueStore.getState().jobs) if (job.batchId === batchId) retained.delete(job.id);
}
export function openUploadReview(id: string) {
  const state = useUploadQueueStore.getState();
  if (!uploadScopeCurrent() || !state.batches.some(item => item.id === id)) return;
  if (state.reviewId && state.reviewId !== id) { popupMessage('Close the current review before opening another batch.', 'info', { position: 'bottom-right' }); return; }
  useUploadQueueStore.setState({ reviewId: id, panelOpen: false });
}
export function dismissUploadBatch(id: string) {
  const state = useUploadQueueStore.getState();
  if (state.committingBatchId === id || state.lockedBatches.includes(id) || state.jobs.some(job => job.batchId === id && !uploadTerminal(job))) return;
  releaseUploadSources(id);
  const ids = new Set(state.jobs.filter(job => job.batchId === id).map(job => job.id));
  useUploadQueueStore.setState({ batches: state.batches.filter(batch => batch.id !== id), jobs: state.jobs.filter(job => job.batchId !== id),
    work: state.work.filter(item => !ids.has(item.jobId)), reviewId: state.reviewId === id ? null : state.reviewId });
}
export function uploadCounts(jobs: UploadJob[]) {
  return { uploaded: jobs.filter(job => job.status === 'uploaded' && !job.deleted).length, failed: jobs.filter(job => job.status === 'failed').length,
    unconfirmed: jobs.filter(job => job.status === 'unconfirmed').length, canceled: jobs.filter(job => job.status === 'canceled').length,
    deleted: jobs.filter(job => job.deleted).length, settled: jobs.filter(uploadTerminal).length, total: jobs.length };
}
export function uploadCountLabel(jobs: UploadJob[]) {
  const count = uploadCounts(jobs);
  return count.uploaded + ' uploaded · ' + count.failed + ' failed · ' + count.unconfirmed + ' not confirmed · ' + count.canceled + ' not processed' + (count.deleted ? ' · ' + count.deleted + ' deleted' : '');
}
useUserStore.subscribe(() => { synchronizeUploadScope(); });
useLibraryStore.subscribe((state, previous) => {
  if (state.studioId && previous.studioId && state.studioId !== previous.studioId) { invalidateUploadQueue(false); scope = identity(); }
});
