import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { Button } from '@mantine/core';
import SchematicRendererInline, { type SchematicRendererInlineHandle } from '../schematicRendererInline/SchematicRendererInline';
import { uploadBatchItem } from '../../lib/schematicBatchUpload';
import customFetch from '../../lib/custom_fetch';
import { claimUpload, fingerprintUpload, openUploadReview, startUploadExecution, finishUpload, invalidateUploadQueue, setUploadStage, synchronizeUploadScope, uploadRuntime,
  uploadScopeCurrent, uploadTerminal, useUploadQueueStore, type UploadJob, type UploadResult } from '../../store/upload_queue_store';
import UploadReview from './UploadReview';
import UploadSummary from './UploadSummary';
import { markUploadsDirty, refreshUploadsIfSafe } from '../../lib/uploadWorkspaceRefresh';
import './uploads.scss';

function UploadWorker({ job, maxBytes }: { job: UploadJob; maxBytes: number }) {
  const preview = useRef<SchematicRendererInlineHandle>(null);
  const started = useRef(false);
  const runtime = uploadRuntime(job.id);
  const signal = runtime?.controller?.signal;
  const process = useCallback(async () => {
    if (started.current || runtime?.executing || !runtime || !signal || signal.aborted) return;
    started.current = true;
    if (!startUploadExecution(job.id, job.attempt)) return;
    try {
      const batch = useUploadQueueStore.getState().batches.find(item => item.id === job.batchId);
      if (!batch || !uploadScopeCurrent()) return;
      await fingerprintUpload(job.id, job.attempt);
      signal.throwIfAborted();
      const result = await uploadBatchItem(runtime.file, preview.current, batch.collections, signal,
        stage => setUploadStage(job.id, job.attempt, stage), runtime.savedId, runtime.prepared, batch.projectId);
      if (!signal.aborted) finishUpload(job.id, job.attempt, result);
    } catch (error) {
      if (signal.aborted) return;
      finishUpload(job.id, job.attempt, { error: error instanceof Error ? error.message : 'Upload failed.',
        ...(error as UploadResult) });
    }
  }, [job.id, job.attempt, job.batchId, runtime, signal]);
  const fail = useCallback((error: string, retryable = true) => {
    if (started.current || runtime?.executing || signal?.aborted) return;
    started.current = true;
    finishUpload(job.id, job.attempt, { error, retryable, code: retryable ? "SCHEMATIC_RENDER_FAILED" : "SCHEMATIC_FILE_INVALID", phase: "preview" });
  }, [job.id, job.attempt, signal, runtime]);
  useEffect(() => {
    if (!runtime || !signal) return;
    if (!/\.(schem|schematic|zip)$/i.test(runtime.file.name)) { fail('Unsupported file type.', false); return; }
    if (runtime.file.size > maxBytes) { fail(`File exceeds the ${Math.floor(maxBytes / 1024 / 1024)} MiB upload limit.`, false); return; }
    void fingerprintUpload(job.id, job.attempt).catch(() => {});
    if (runtime.prepared || runtime.savedId) void process();
    let remaining = 150000;
    let last = Date.now();
    const visibility = () => { last = Date.now(); };
    document.addEventListener('visibilitychange', visibility);
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (document.visibilityState !== 'hidden' && !useUploadQueueStore.getState().jobs.find(item => item.id === job.id)?.stage.startsWith('Waiting for upload slot')) remaining -= now - last;
      last = now;
      if (remaining <= 0 && !signal.aborted) finishUpload(job.id, job.attempt, { error: 'Processing timed out. Check Library if a save may have completed.', unconfirmed: useUploadQueueStore.getState().jobs.find(item => item.id === job.id)?.stage === 'Uploading' });
    }, 1000);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', visibility); };
  }, [runtime, signal, maxBytes, fail, process, job.id, job.attempt]);
  const needsRenderer = runtime && !runtime.prepared && !runtime.savedId && runtime.file.size <= maxBytes && /\.(schem|schematic|zip)$/i.test(runtime.file.name);
  return needsRenderer ? <div className="upload-queue-worker" aria-hidden="true" inert>
    <SchematicRendererInline ref={preview} background schematicFile={runtime.file} schematicName={job.filename} onReady={process} onError={fail} />
  </div> : null;
}

export default function UploadQueueHost() {
  const state = useUploadQueueStore();
  const [limits, setLimits] = useState<{ version: number; bytes: number } | null>(null);
  const maxBytes = limits?.version === state.version ? limits.bytes : null;
  const hasBatches = state.batches.length > 0;
  const notificationIds = useRef(new Set<string>());
  useEffect(() => {
    const invalidate = () => { invalidateUploadQueue(); };
    const saved = () => { markUploadsDirty(); };
    window.addEventListener('upload-work-saved', saved);
    const tick = () => {
      const valid = synchronizeUploadScope();
      if (!valid) {
        for (const id of notificationIds.current) toast.dismiss(id);
        notificationIds.current.clear();
        return;
      }
      if (document.visibilityState !== 'hidden' && maxBytes !== null) claimUpload();
      void refreshUploadsIfSafe();
    };
    window.addEventListener('upload-session-invalidated', invalidate);
    window.addEventListener('focus', tick);
    window.addEventListener('storage', tick);
    document.addEventListener('visibilitychange', tick);
    const timer = window.setInterval(tick, 500);
    tick();
    return () => { clearInterval(timer); window.removeEventListener('upload-work-saved', saved); window.removeEventListener('upload-session-invalidated', invalidate); window.removeEventListener('focus', tick); window.removeEventListener('storage', tick); document.removeEventListener('visibilitychange', tick); };
  }, [maxBytes]);
  useEffect(() => {
    if (!hasBatches || maxBytes !== null) return;
    const controller = new AbortController();
    customFetch<{ max_file_bytes?: number; review_contract_version?: number }>('/schematics/upload-capabilities', 'GET', undefined, {}, controller.signal, { timeoutMs: 10000 })
      .then(response => {
        if (!controller.signal.aborted && uploadScopeCurrent()) { useUploadQueueStore.setState({ reviewContract: response.data?.review_contract_version === 1 ? 1 : 0, maxFileBytes: response.data?.max_file_bytes || 10 * 1024 * 1024 }); setLimits({ version: state.version, bytes: Number.isSafeInteger(response.data?.max_file_bytes) && response.data.max_file_bytes! > 0 ? response.data.max_file_bytes! : 10 * 1024 * 1024 }); }
      }).catch(() => { if (!controller.signal.aborted && uploadScopeCurrent()) setLimits({ version: state.version, bytes: 10 * 1024 * 1024 }); });
    return () => controller.abort();
  }, [hasBatches, maxBytes, state.version]);
  useEffect(() => {
    for (const batch of state.batches) {
      notificationIds.current.add(`upload-queued-${batch.id}`);
      const jobs = state.jobs.filter(job => job.batchId === batch.id);
      if (batch.notified || jobs.some(job => !uploadTerminal(job)) || !uploadScopeCurrent()) continue;
      useUploadQueueStore.setState(current => ({ batches: current.batches.map(item => item.id === batch.id ? { ...item, notified: true } : item) }));
      const id = `upload-complete-${batch.id}`;
      notificationIds.current.add(id);
      const attention = jobs.some(job => job.status === 'failed' || job.status === 'unconfirmed' || job.warnings?.length);
      toast(<div className="upload-completion"><div className="upload-completion__title">Uploads finished</div><UploadSummary jobs={jobs} /><Button size="compact-sm" fullWidth onClick={() => {
        if (uploadScopeCurrent() && useUploadQueueStore.getState().batches.some(item => item.id === batch.id)) openUploadReview(batch.id);
      }}>Review uploads</Button></div>, { toastId: id, className: 'upload-completion-toast', icon: false, position: 'bottom-right', type: attention ? 'warning' : 'success', autoClose: 8000, closeOnClick: false });
    }
  }, [state.jobs, state.batches]);
  useEffect(() => {
    for (const id of notificationIds.current) toast.dismiss(id);
    notificationIds.current.clear();
  }, [state.version]);
  useEffect(() => {
    if (!state.reviewId) return;
    toast.dismiss('upload-complete-' + state.reviewId);
    toast.dismiss('upload-queued-' + state.reviewId);
    toast.dismiss('upload-review-complete-' + state.reviewId);
  }, [state.reviewId]);
  useEffect(() => {
    if (state.panelOpen && !state.work.some(work => !work.settled)) useUploadQueueStore.setState({ panelOpen: false });
  }, [state.panelOpen, state.work]);
  const active = state.jobs.find(job => job.id === state.activeId);
  return <>
    {active && maxBytes !== null && <UploadWorker key={`${active.id}:${active.attempt}`} job={active} maxBytes={maxBytes} />}
    <UploadReview key={state.version + ':' + (state.reviewId ?? 'closed')} />
  </>;
}
