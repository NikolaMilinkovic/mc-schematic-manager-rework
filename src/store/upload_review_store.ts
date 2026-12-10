import { create } from 'zustand';
import customFetch from '../lib/custom_fetch';
import { popupMessage } from '../lib/popupMessage';
import { schematicMembershipWrites } from '../lib/schematicMembershipWrites';
import { markReviewMutationDirty } from '../lib/uploadWorkspaceRefresh';
import { useUserStore } from './user_store';
import { dismissUploadBatch, releaseUploadSources, uploadScopeCurrent, uploadTerminal, useUploadQueueStore } from './upload_queue_store';
import type { Schematic } from './schematic_store';
import type { Collection } from '../pages/upload_schematics/components/collectionsPicker/CollectionsPicker';

export type ReviewFields = { name: string; description: string; tagIds: string[]; collections: Collection[] };
export type ReviewBaseline = ReviewFields & { version: number; membershipsLoaded: boolean; asset: Schematic };
export type ReviewIntent = { jobId: string; assetId: string; kind: 'patch' | 'delete'; expectedVersion: number; fields: ReviewFields; expectedCollectionIds?: string[] };
export type ReviewItem = { baseline?: ReviewBaseline; draft?: ReviewFields; loading?: boolean; membershipError?: string; error?: string;
  pendingDelete?: boolean; latest?: ReviewBaseline; conflict?: boolean; unavailable?: boolean; intent?: ReviewIntent; outcome?: 'saved' | 'deleted' | 'unknown' | 'rejected'; warnings?: string[] };
type ReviewBatch = { selectedId?: string; revision: number; message?: string; finished?: boolean };
export type ReviewCommit = { id: number; batchId: string; revision: number; settled: number; total: number; active: boolean; failed: number };
type ReviewState = { items: Record<string, ReviewItem>; batches: Record<string, ReviewBatch>; commit: ReviewCommit | null };
export const useUploadReviewStore = create<ReviewState>(() => ({ items: {}, batches: {}, commit: null }));
let serial = 0;
let commitController: AbortController | null = null;
const loading = new Map<string, number>();
const ids = (collections: Collection[]) => collections.map(item => item.collection_id).sort();
const equalIds = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
export function reviewPermission(kind: 'edit_schematic' | 'remove_schematic') {
  return Boolean((useUserStore.getState().activeUser?.permissions as { schematic?: Record<string, boolean> })?.schematic?.[kind]);
}
export function reviewDirty(item?: ReviewItem) {
  if (!item?.baseline || !item.draft) return false;
  const a = item.baseline, b = item.draft;
  return a.name !== b.name.trim() || a.description !== b.description.trim() || !equalIds(a.tagIds, b.tagIds) || !equalIds(ids(a.collections), ids(b.collections));
}
function syncLocks() {
  const queue = useUploadQueueStore.getState(), state = useUploadReviewStore.getState();
  const lockedBatches = [...new Set(queue.jobs.filter(job => {
    const item = state.items[job.id]; return item?.pendingDelete || item?.intent || reviewDirty(item);
  }).map(job => job.batchId))];
  if (!equalIds(queue.lockedBatches, lockedBatches)) useUploadQueueStore.setState({ lockedBatches });
}
function setItem(id: string, patch: Partial<ReviewItem>, revision = false) {
  const job = useUploadQueueStore.getState().jobs.find(item => item.id === id);
  if (!job || !uploadScopeCurrent()) return;
  useUploadReviewStore.setState(state => ({ items: { ...state.items, [id]: { ...state.items[id], ...patch } },
    ...(revision ? { batches: { ...state.batches, [job.batchId]: { ...state.batches[job.batchId], revision: (state.batches[job.batchId]?.revision ?? 0) + 1, finished: false, message: undefined } } } : {}) }));
  syncLocks();
}
export function selectReviewItem(batchId: string, id: string) {
  if (!uploadScopeCurrent()) return;
  useUploadReviewStore.setState(state => ({ batches: { ...state.batches, [batchId]: { ...state.batches[batchId], revision: state.batches[batchId]?.revision ?? 0, selectedId: id } } }));
}
export function editReviewItem(id: string, patch: Partial<ReviewFields>) {
  const job = useUploadQueueStore.getState().jobs.find(item => item.id === id), item = useUploadReviewStore.getState().items[id];
  if (!job || !item?.draft || item.intent || item.pendingDelete || !reviewPermission('edit_schematic') || useUploadQueueStore.getState().committingBatchId === job.batchId) return;
  setItem(id, { draft: { ...item.draft, ...patch }, error: undefined, outcome: undefined }, true);
}
export function toggleReviewDelete(id: string) {
  const job = useUploadQueueStore.getState().jobs.find(item => item.id === id), item = useUploadReviewStore.getState().items[id];
  if (!job || job.deleted || !item?.baseline || item.intent || !reviewPermission('remove_schematic') || useUploadQueueStore.getState().committingBatchId === job.batchId) return;
  setItem(id, { pendingDelete: !item.pendingDelete, error: undefined }, true);
}
function snapshot(value: Schematic & { __v?: number }, collections: Collection[] = [], membershipsLoaded = false): ReviewBaseline {
  if (!Number.isSafeInteger(value.__v) || value.__v! < 0) throw new Error('This API does not provide a schematic version. Update the backend to save review changes.');
  const asset: Schematic = { _id: value._id, name: value.name, description: value.description ?? '', tags: value.tags ?? [], tag_ids: value.tag_ids ?? [],
    created_at: value.created_at, original_file_name: value.original_file_name, image: value.image, blur_hash: value.blur_hash };
  return { name: asset.name, description: asset.description ?? '', tagIds: asset.tag_ids, collections, membershipsLoaded, version: value.__v!, asset };
}
export async function loadReviewItem(id: string, signal: AbortSignal, mode: 'normal' | 'reload' | 'reapply' | 'compare' = 'normal') {
  const queue = useUploadQueueStore.getState(), job = queue.jobs.find(item => item.id === id);
  const old = useUploadReviewStore.getState().items[id];
  if (!job?.schematic || job.deleted || old?.intent || (old?.baseline && mode === 'normal' && !old.membershipError)) return;
  const request = ++serial; loading.set(id, request);
  const current = () => queue.version === useUploadQueueStore.getState().version && uploadScopeCurrent() && loading.get(id) === request;
  setItem(id, { loading: true });
  try {
    const [record, membership] = await Promise.all([
      customFetch<Schematic & { __v?: number; message?: string }>(`/schematics/${job.schematic._id}`, 'GET', undefined, {}, signal, { timeoutMs: 30000 }),
      customFetch<{ currentCollections?: Collection[]; schematic_version?: number }>(`/schematics/${job.schematic._id}/collections`, 'GET', undefined, {}, signal, { timeoutMs: 30000 }).catch(() => null),
    ]);
    if (!current() || signal.aborted) return;
    if (record.status !== 200 || record.data?._id !== job.schematic._id) {
      setItem(id, { error: record.data?.message || 'This schematic is unavailable.', unavailable: [403, 404].includes(record.status) }); return;
    }
    const membersValid = membership?.status === 200 && Array.isArray(membership.data?.currentCollections) && membership.data.schematic_version === record.data.__v;
    const baseline = snapshot(record.data, membersValid ? membership!.data.currentCollections! : [], membersValid);
    if (mode === 'compare') { setItem(id, { latest: baseline }); return; }
    const existing = useUploadReviewStore.getState().items[id];
    let draft: ReviewFields = baseline;
    if (existing?.baseline && existing.draft && mode !== 'reload') {
      const a = existing.baseline, b = existing.draft;
      draft = { ...baseline,
        ...(a.name !== b.name ? { name: b.name } : {}),
        ...(a.description !== b.description ? { description: b.description } : {}),
        ...(!equalIds(a.tagIds, b.tagIds) ? { tagIds: b.tagIds } : {}),
        ...(!equalIds(ids(a.collections), ids(b.collections)) ? { collections: b.collections } : {}) };
      if (mode === 'normal') {
        if (existing.baseline.version !== baseline.version) { setItem(id, { error: 'This schematic changed. Load current details or reapply your edits.', conflict: true }); return; }
        draft = { ...existing.draft, collections: !existing.baseline.membershipsLoaded && membersValid ? baseline.collections : existing.draft.collections };
      }
    }
    setItem(id, { baseline, draft, loading: false, unavailable: false, conflict: false, intent: undefined, error: undefined,
      pendingDelete: mode === 'reload' ? false : existing?.pendingDelete,
      membershipError: membersValid ? undefined : 'Could not load a current collection baseline. Retry loading to edit collections.' }, mode !== 'normal');
  } catch (error) { if (current() && !signal.aborted) setItem(id, { error: error instanceof Error ? error.message : 'Could not load this schematic.' }); }
  finally { if (current()) { setItem(id, { loading: false }); loading.delete(id); } }
}
export function discardReviewChanges(batchId: string) {
  const queue = useUploadQueueStore.getState(), state = useUploadReviewStore.getState();
  if (queue.committingBatchId === batchId || queue.jobs.some(job => job.batchId === batchId && state.items[job.id]?.intent)) return false;
  const items = { ...state.items };
  for (const job of queue.jobs.filter(job => job.batchId === batchId)) {
    const item = items[job.id];
    if (item) items[job.id] = { ...item, draft: item.baseline, pendingDelete: false, error: undefined, conflict: false, outcome: undefined };
  }
  useUploadReviewStore.setState({ items, batches: { ...state.batches, [batchId]: { ...state.batches[batchId], revision: (state.batches[batchId]?.revision ?? 0) + 1 } } });
  syncLocks(); return true;
}
export function resolveReviewConflict(id: string, keepEdits: boolean) {
  const item = useUploadReviewStore.getState().items[id];
  if (!item?.baseline || !item.draft || !item.latest || item.intent) return;
  const base = item.baseline, draft = item.draft, next = item.latest;
  const fields: ReviewFields = keepEdits ? { ...next,
    ...(base.name !== draft.name ? { name: draft.name } : {}),
    ...(base.description !== draft.description ? { description: draft.description } : {}),
    ...(!equalIds(base.tagIds, draft.tagIds) ? { tagIds: draft.tagIds } : {}),
    ...(!equalIds(ids(base.collections), ids(draft.collections)) ? { collections: draft.collections } : {}) } : next;
  setItem(id, { baseline: next, draft: fields, latest: undefined, conflict: false, unavailable: false, error: undefined,
    pendingDelete: keepEdits ? item.pendingDelete : false }, true);
}
export function discardReviewItem(id: string) {
  const item = useUploadReviewStore.getState().items[id], queue = useUploadQueueStore.getState();
  const job = queue.jobs.find(value => value.id === id);
  if (!item || !job || item.intent || queue.committingBatchId === job.batchId) return;
  setItem(id, { draft: item.baseline, pendingDelete: false, error: undefined, conflict: false, latest: undefined, outcome: undefined }, true);
}
export function prepareReviewFinish(batchId: string): { revision: number; deletes: number; error?: string } {
  const queue = useUploadQueueStore.getState(), state = useUploadReviewStore.getState();
  const revision = state.batches[batchId]?.revision ?? 0;
  const fail = (error: string) => ({ revision, deletes: 0, error });
  if (!uploadScopeCurrent()) return fail('Your session changed.');
  if (queue.committingBatchId) return fail('Another review is saving. You can keep reviewing while it finishes.');
  if (queue.jobs.some(job => job.batchId === batchId && !uploadTerminal(job))) return fail('Wait for this batch’s retry to finish.');
  let deletes = 0;
  for (const job of queue.jobs.filter(job => job.batchId === batchId && !job.deleted)) {
    const item = state.items[job.id];
    if (!item || (!item.pendingDelete && !item.intent && !reviewDirty(item))) continue;
    let error: string | undefined;
    if (queue.reviewContract !== 1) error = 'Update the backend before saving review changes.';
    else if (!reviewPermission(item.pendingDelete || item.intent?.kind === 'delete' ? 'remove_schematic' : 'edit_schematic')) error = 'You no longer have permission for this change. Discard it or ask your studio owner.';
    else if (item.conflict || item.unavailable) error = item.error || 'Resolve this item before finishing.';
    else if (!item.pendingDelete && !item.intent) {
      if (!item.draft?.name.trim()) error = 'Name is required.';
      else if (item.draft.description.length > 5000) error = 'Description must be at most 5000 characters.';
      else if (!item.draft.tagIds.length || item.draft.tagIds.length > 100) error = 'Select between 1 and 100 studio tags.';
      else if (!item.baseline?.membershipsLoaded && !equalIds(ids(item.draft.collections), ids(item.baseline?.collections ?? []))) error = 'Load collection membership before changing it.';
    }
    if (error) { setItem(job.id, { error }); selectReviewItem(batchId, job.id); return fail(error); }
    if (item.pendingDelete || item.intent?.kind === 'delete') deletes++;
  }
  return { revision, deletes };
}
function intentFor(jobId: string): ReviewIntent | null {
  const job = useUploadQueueStore.getState().jobs.find(item => item.id === jobId), item = useUploadReviewStore.getState().items[jobId];
  if (!job?.schematic || !item?.baseline || !item.draft || job.deleted) return null;
  if (item.intent) return item.intent;
  if (!item.pendingDelete && !reviewDirty(item)) return null;
  return { jobId, assetId: job.schematic._id, kind: item.pendingDelete ? 'delete' : 'patch', expectedVersion: item.baseline.version,
    fields: { name: item.draft.name.trim(), description: item.draft.description.trim(), tagIds: [...item.draft.tagIds], collections: [...item.draft.collections] },
    ...(!equalIds(ids(item.baseline.collections), ids(item.draft.collections)) ? { expectedCollectionIds: ids(item.baseline.collections) } : {}) };
}
type SavedReview = { schematic_id: string; name: string; description: string; tag_ids: string[]; tags: string[]; version: number; currentCollections: Collection[]; warnings?: string[] };
function canonical(value: SavedReview, intent: ReviewIntent) {
  if (value?.schematic_id !== intent.assetId || typeof value.name !== 'string' || typeof value.description !== 'string' || !Array.isArray(value.tag_ids) || !Array.isArray(value.tags) || !Number.isSafeInteger(value.version) || value.version <= intent.expectedVersion || !Array.isArray(value.currentCollections)) throw new Error('Save response was incomplete. Checking the saved schematic.');
  return value;
}
function applySaved(intent: ReviewIntent, saved?: SavedReview, warnings: string[] = []) {
  if (!uploadScopeCurrent()) return;
  const item = useUploadReviewStore.getState().items[intent.jobId];
  if (!item?.baseline) return;
  if (intent.kind === 'delete') {
    useUploadQueueStore.setState(state => ({ jobs: state.jobs.map(job => job.id === intent.jobId ? { ...job, deleted: true } : job) }));
    setItem(intent.jobId, { pendingDelete: false, draft: item.baseline, intent: undefined, error: undefined, conflict: false, outcome: 'deleted', warnings });
    markReviewMutationDirty(intent.assetId);
  } else if (saved) {
    const baseline: ReviewBaseline = { name: saved.name, description: saved.description, tagIds: saved.tag_ids, collections: saved.currentCollections,
      version: saved.version, membershipsLoaded: true, asset: { ...item.baseline.asset, name: saved.name, description: saved.description, tags: saved.tags, tag_ids: saved.tag_ids } };
    setItem(intent.jobId, { baseline, draft: baseline, intent: undefined, error: undefined, conflict: false, outcome: 'saved', warnings: saved.warnings ?? warnings });
    useUploadQueueStore.setState(state => ({ jobs: state.jobs.map(job => job.id === intent.jobId && job.schematic ? { ...job, schematic: { ...job.schematic, name: saved.name, description: saved.description, tags: saved.tags, tag_ids: saved.tag_ids } } : job) }));
    markReviewMutationDirty(undefined, baseline.asset);
  }
}
async function reconcile(intent: ReviewIntent, signal: AbortSignal): Promise<boolean> {
  const record = await customFetch<Schematic & { __v?: number }>(`/schematics/${intent.assetId}`, 'GET', undefined, {}, signal, { timeoutMs: 15000 });
  signal.throwIfAborted();
  if (intent.kind === 'delete' && record.status === 404) { applySaved(intent, undefined, ['Schematic is already absent from Library.']); return true; }
  if (record.status !== 200 || record.data?._id !== intent.assetId) return false;
  if (intent.kind === 'patch') {
    const b = snapshot(record.data);
    const membership = await customFetch<{ currentCollections: Collection[]; schematic_version: number }>(`/schematics/${intent.assetId}/collections`, 'GET', undefined, {}, signal, { timeoutMs: 15000 });
    if (membership.status === 200 && membership.data?.schematic_version === b.version && b.version > intent.expectedVersion && b.name === intent.fields.name && b.description === intent.fields.description && equalIds(b.tagIds, intent.fields.tagIds) && (!intent.expectedCollectionIds || equalIds(ids(membership.data.currentCollections), ids(intent.fields.collections)))) {
      applySaved(intent, { schematic_id: intent.assetId, name: b.name, description: b.description, tag_ids: b.tagIds, tags: b.asset.tags, version: b.version, currentCollections: membership.data.currentCollections }, ['Saved changes confirmed from Library.']); return true;
    }
  }
  if ((record.data.__v ?? 0) > intent.expectedVersion) setItem(intent.jobId, { intent: undefined, conflict: true, error: 'This schematic changed. Load current details or reapply your edits.', outcome: 'rejected' });
  return false;
}
export async function finishReview(batchId: string, revision: number, deletionConfirmed = false) {
  const prepared = prepareReviewFinish(batchId);
  if (prepared.error || prepared.revision !== revision || (prepared.deletes && !deletionConfirmed)) return;
  const queue = useUploadQueueStore.getState();
  const intents = queue.jobs.filter(job => job.batchId === batchId).map(job => intentFor(job.id)).filter((value): value is ReviewIntent => Boolean(value));
  const id = ++serial, controller = new AbortController(); commitController = controller;
  const current = () => queue.version === useUploadQueueStore.getState().version && uploadScopeCurrent() && useUploadReviewStore.getState().commit?.id === id;
  useUploadQueueStore.setState({ committingBatchId: batchId });
  useUploadReviewStore.setState({ commit: { id, batchId, revision, settled: 0, total: intents.length, active: true, failed: 0 } });
  const endWrite = schematicMembershipWrites.begin();
  let failed = 0;
  let finished = false;
  try {
    for (let index = 0; index < intents.length; index++) {
      const intent = intents[index];
      if (!current() || controller.signal.aborted) return;
      let sent = false;
      try {
        if (!reviewPermission(intent.kind === 'delete' ? 'remove_schematic' : 'edit_schematic')) throw new Error('You no longer have permission for this change.');
        let body: BodyInit;
        if (intent.kind === 'delete') body = JSON.stringify({ expectedVersion: intent.expectedVersion });
        else {
          const form = new FormData(); form.set('expectedVersion', String(intent.expectedVersion));
          form.set('schematicName', intent.fields.name); form.set('description', intent.fields.description); form.set('tag_ids', JSON.stringify(intent.fields.tagIds));
          if (intent.expectedCollectionIds) {
            const next = ids(intent.fields.collections);
            form.set('expectedCollectionIds', JSON.stringify(intent.expectedCollectionIds));
            form.set('updatedCollections', JSON.stringify(next.filter(value => !intent.expectedCollectionIds!.includes(value)).map(collection_id => ({ collection_id }))));
            form.set('removedCollections', JSON.stringify(intent.expectedCollectionIds.filter(value => !next.includes(value)).map(collection_id => ({ collection_id }))));
          }
          body = form;
        }
        const response = await customFetch<SavedReview & { code?: string; message?: string; outcome?: string; succeededIds?: string[]; unknownIds?: string[]; failed?: { id: string; code: string }[]; warnings?: string[] }>(`/schematics/${intent.assetId}`, intent.kind === 'delete' ? 'DELETE' : 'PATCH', body,
          intent.kind === 'delete' ? { 'Content-Type': 'application/json' } : {}, controller.signal, { onStarted: () => { sent = true; } });
        if (!current()) return;
        if (intent.kind === 'delete' && response.data?.outcome === 'committed' && response.data.succeededIds?.includes(intent.assetId) && !response.data.unknownIds?.length) {
          const warnings = (response.data.warnings ?? []).map(value => typeof value === 'string' ? value : 'Deleted schematic; its stored image still needs cleanup.');
          applySaved(intent, undefined, warnings);
        } else if (intent.kind === 'patch' && response.status === 200) applySaved(intent, canonical(response.data, intent));
        else {
          const uncertain = response.data?.code === 'SCHEMATIC_SAVE_UNCERTAIN' || response.data?.outcome === 'unknown' || (response.status >= 500 && !['SCHEMATIC_BUSY', 'PERSONAL_TRANSACTION_BUSY', 'TAG_TRANSACTION_BUSY'].includes(response.data?.code ?? ''));
          if (!uncertain) {
            if (intent.kind === 'delete' && response.data?.failed?.some(value => value.id === intent.assetId && value.code === 'UNAVAILABLE')) {
              try { if (await reconcile(intent, controller.signal)) continue; } catch { /* Keep the definite rejection and its draft. */ }
            }
            setItem(intent.jobId, { intent: undefined, error: response.data?.message || 'Could not save this change.', conflict: ['SCHEMATIC_EDIT_CONFLICT', 'SCHEMATIC_MEMBERSHIP_CONFLICT'].includes(response.data?.code ?? ''), unavailable: response.status === 404, outcome: 'rejected' });
            failed++; continue;
          }
          throw new Error(response.data?.message || 'Save outcome is not confirmed.');
        }
      } catch (error) {
        if (!current() || controller.signal.aborted) return;
        if (sent) {
          setItem(intent.jobId, { intent, outcome: 'unknown', error: 'Save was not confirmed. Use Finish to check and retry this change. Your draft is preserved.' });
          try { if (await reconcile(intent, controller.signal)) continue; } catch { /* Retain the original guarded intent for explicit retry. */ }
        } else setItem(intent.jobId, { error: error instanceof Error ? error.message : 'Could not save this change.', outcome: 'rejected' });
        failed++;
      } finally {
        if (current()) useUploadReviewStore.setState({ commit: { id, batchId, revision, total: intents.length, settled: index + 1, active: true, failed } });
      }
    }
    if (!current()) return;
    const message = failed ? failed + ' changes need attention. Successful changes are saved.' : 'Review finished. Changes saved.';
    useUploadReviewStore.setState(state => ({ commit: { id, batchId, revision, total: intents.length, settled: intents.length, active: false, failed },
      batches: { ...state.batches, [batchId]: { ...state.batches[batchId], revision, message, finished: !failed } } }));
    const reviewWasOpen = Boolean(useUploadQueueStore.getState().reviewId);
    if (!failed) {
      finished = true;
      releaseUploadSources(batchId);
      useUploadQueueStore.setState(state => ({ batches: state.batches.map(batch => batch.id === batchId ? { ...batch, reviewed: true } : batch),
        ...(state.reviewId === batchId && useUploadReviewStore.getState().batches[batchId]?.revision === revision ? { reviewId: null } : {}) }));
    } else {
      const problem = intents.find(intent => { const item = useUploadReviewStore.getState().items[intent.jobId]; return item?.error || item?.intent; });
      if (problem) selectReviewItem(batchId, problem.jobId);
    }
    if (!reviewWasOpen) popupMessage(message, failed ? 'warning' : 'success', { position: 'bottom-right', toastId: 'upload-review-complete-' + batchId });
  } finally {
    endWrite();
    if (queue.version === useUploadQueueStore.getState().version) useUploadQueueStore.setState({ committingBatchId: null });
    if (commitController === controller) commitController = null;
    syncLocks();
    if (finished && queue.version === useUploadQueueStore.getState().version) dismissUploadBatch(batchId);
  }
}
useUploadQueueStore.subscribe((state, previous) => {
  if (state.version !== previous.version) { commitController?.abort(); commitController = null; loading.clear(); useUploadReviewStore.setState({ items: {}, batches: {}, commit: null }); }
  else if (state.batches.length < previous.batches.length) {
    const jobIds = new Set(state.jobs.map(job => job.id)), batchIds = new Set(state.batches.map(batch => batch.id));
    useUploadReviewStore.setState(current => ({ items: Object.fromEntries(Object.entries(current.items).filter(([id]) => jobIds.has(id))), batches: Object.fromEntries(Object.entries(current.batches).filter(([id]) => batchIds.has(id))) }));
  }
});
