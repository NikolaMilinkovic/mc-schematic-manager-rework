import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Group, Loader, Popover, Progress, Text, Textarea, TextInput } from '@mantine/core';
import { IconChevronDown, IconChevronLeft, IconChevronRight, IconTrash } from '@tabler/icons-react';
import AppModal from '../appModal/AppModal';
import ActionConfirmModal from '../actionConfirmModal/ActionConfirmModal';
import SchematicRendererInline from '../schematicRendererInline/SchematicRendererInline';
import customFetch from '../../lib/custom_fetch';
import { hasUploadSource, retryUploadJob, uploadTerminal, useUploadQueueStore, type UploadJob } from '../../store/upload_queue_store';
import { discardReviewItem, editReviewItem, finishReview, loadReviewItem, prepareReviewFinish,
  resolveReviewConflict, reviewDirty, selectReviewItem, toggleReviewDelete, useUploadReviewStore } from '../../store/upload_review_store';
import { useUserStore } from '../../store/user_store';
import TagsInput from '../../pages/upload_schematics/components/tagsInput/TagsInput';
import CollectionsPicker from '../../pages/upload_schematics/components/collectionsPicker/CollectionsPicker';
import { useCollectionsStore } from '../../store/collections_store';
import './uploads.scss';

type Confirmation = { kind: 'finish'; batchId: string; revision: number; deletes: number } |
  { kind: 'discard'; batchId: string; jobId: string } |
  { kind: 'retry'; batchId: string; jobId: string; file?: File };

function Diagnostic({ message }: { message: string }) {
  return <Alert color="orange" className="upload-review__diagnostic" role="alert">
    <span>{message.length > 160 ? message.slice(0, 157) + '…' : message}</span>
    {message.length > 160 && <Popover width={340} withinPortal><Popover.Target><Button variant="subtle" size="compact-xs">Show details</Button></Popover.Target>
      <Popover.Dropdown><div className="upload-review__error-details">{message}</div></Popover.Dropdown></Popover>}
  </Alert>;
}
function ReviewPreview({ job, maxBytes, version }: { job: UploadJob; maxBytes: number; version?: number }) {
  const [state, setState] = useState<{ file?: File; error?: string } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new DOMException('Preview download timed out.', 'TimeoutError')), 30000);
    const assetId = job.schematic?._id;
    let mounted = true;
    void (async () => {
      try {
        if (!assetId) return;
        const response = await customFetch<Response>(`/schematics/${assetId}/file`, 'GET', undefined, {}, controller.signal);
        if (!(response.data instanceof Response) || !response.data.ok || !response.data.body) throw new Error('Could not load the 3D preview.');
        if (Number(response.data.headers.get('Content-Length')) > maxBytes) throw new Error('Preview exceeds the file size limit.');
        const reader = response.data.body.getReader(), chunks: BlobPart[] = [];
        let size = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > maxBytes) { await reader.cancel(); throw new Error('Preview exceeds the file size limit.'); }
          chunks.push(new Uint8Array(value));
        }
        controller.signal.throwIfAborted();
        if (mounted) setState({ file: new File(chunks, job.filename, { type: 'application/octet-stream' }) });
      } catch (error) { if (mounted) setState({ error: error instanceof Error ? error.message : 'Could not load preview.' }); }
      finally { clearTimeout(timer); }
    })();
    return () => { mounted = false; clearTimeout(timer); controller.abort(); };
  }, [job.schematic?._id, job.filename, maxBytes, version]);
  if (state?.file) return <SchematicRendererInline key={version} schematicFile={state.file} schematicName={job.schematic?.name} onError={error => setState({ error })} />;
  return <div className="upload-review__preview-placeholder">{state?.error ? <>
    {job.schematic?.image?.url && <img src={job.schematic.image.url} alt="Saved schematic thumbnail" />}
    <Text size="xs">{state.error} Details can still be edited.</Text>
  </> : <Loader size="sm" aria-label="Loading selected preview" />}</div>;
}

export default function UploadReview() {
  const queue = useUploadQueueStore(), review = useUploadReviewStore();
  const permissions = useUserStore(state => state.activeUser?.permissions) as { schematic?: { edit_schematic?: boolean; remove_schematic?: boolean } } | undefined;
  const collections = useCollectionsStore();
  const fetchCollectionOptions = collections.fetchCollectionOptions;
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [retrying, setRetrying] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const actionRead = useRef<AbortController | null>(null);
  const batch = queue.batches.find(item => item.id === queue.reviewId);
  const jobs = queue.jobs.filter(job => job.batchId === batch?.id);
  const uploaded = jobs.filter(job => job.schematic), failed = jobs.filter(job => !job.schematic);
  const ordered = [...uploaded, ...failed];
  const selectedId = batch && review.batches[batch.id]?.selectedId;
  const selected = ordered.find(job => job.id === selectedId) ?? ordered[0];
  const item = selected && review.items[selected.id];
  const selectedAssetId = selected?.schematic?._id;
  const busy = queue.committingBatchId === batch?.id;
  const commit = review.commit?.batchId === batch?.id ? review.commit : null;
  useEffect(() => {
    if (!selected?.id || !selectedAssetId || selected.deleted) return;
    const controller = new AbortController();
    void loadReviewItem(selected.id, controller.signal);
    return () => controller.abort();
  }, [selected?.id, selectedAssetId, selected?.deleted, queue.version]);
  useEffect(() => () => { actionRead.current?.abort(); }, [selected?.id, queue.reviewId, queue.version]);
  const batchId = batch?.id;
  useEffect(() => {
    if (!batchId) return;
    void fetchCollectionOptions();
  }, [batchId, fetchCollectionOptions]);
  if (!batch) return null;
  const index = ordered.findIndex(job => job.id === selected?.id);
  const changes = jobs.filter(job => review.items[job.id]?.pendingDelete || reviewDirty(review.items[job.id]) || review.items[job.id]?.intent).length;
  const mutable = Boolean(item?.draft && !busy && !item.pendingDelete && !item.intent && !item.unavailable && !selected?.deleted && permissions?.schematic?.edit_schematic);
  const choose = (id: string) => { const group = uploaded.some(job => job.id === id) ? 'Uploaded' : 'Failed'; setCollapsed(current => ({ ...current, [group]: false })); selectReviewItem(batch.id, id); setItemsOpen(false); setError(null); };
  const close = () => { setConfirmation(null); useUploadQueueStore.setState({ reviewId: null }); };
  const reload = (mode: 'normal' | 'compare' = 'normal') => {
    if (!selected) return;
    actionRead.current?.abort(); const controller = new AbortController(); actionRead.current = controller;
    void loadReviewItem(selected.id, controller.signal, mode);
  };
  const startFinish = () => {
    const prepared = prepareReviewFinish(batch.id); setError(prepared.error ?? null);
    if (prepared.error) return;
    if (prepared.deletes) setConfirmation({ kind: 'finish', batchId: batch.id, revision: prepared.revision, deletes: prepared.deletes });
    else void finishReview(batch.id, prepared.revision);
  };
  async function retry(file?: File, acknowledged = false) {
    if (!selected) return;
    if (selected.status === 'unconfirmed' && !selected.savedId && !acknowledged) { setConfirmation({ kind: 'retry', batchId: batch!.id, jobId: selected.id, file }); return; }
    setRetrying(true);
    try { setError(await retryUploadJob(selected.id, file, acknowledged)); }
    catch { setError('Could not read the selected file.'); }
    finally { setRetrying(false); }
  }
  const confirm = () => {
    const pending = confirmation; setConfirmation(null);
    if (!pending || pending.batchId !== useUploadQueueStore.getState().reviewId) return;
    if (pending.kind === 'finish') void finishReview(pending.batchId, pending.revision, true);
    if (pending.kind === 'retry' && pending.jobId === selected?.id) void retry(pending.file, true);
    if (pending.kind === 'discard') discardReviewItem(pending.jobId);
  };
  const statusColor = (job: UploadJob) => job.deleted || job.status === 'canceled' ? 'neutral' : review.items[job.id]?.unavailable || job.status === 'failed' ? 'failed' : review.items[job.id]?.pendingDelete || job.status === 'unconfirmed' ? 'pending' : job.status === 'uploaded' ? 'uploaded' : 'pending';
  const groups = [{ label: 'Uploaded', entries: uploaded }, { label: 'Failed', entries: failed }];
  const expandedGroups = groups.filter(group => !collapsed[group.label] && group.entries.length).length;
  const fixedHeight = groups.reduce((height, group) => height + (collapsed[group.label] ? 28 : group.entries.length ? 0 : 58), 0);
  // Explicit track sizes also animate when the last open group collapses.
  const groupTrack = (label: string, entries: UploadJob[]) => `minmax(28px, ${collapsed[label] ? '28px' : entries.length ? `calc((100% - 14px - ${fixedHeight}px) / ${expandedGroups})` : '58px'})`;
  const list = (label: string, entries: UploadJob[]) => <section className={'upload-review__group' + (collapsed[label] ? ' is-collapsed' : '')} aria-label={label}>
    <button type="button" className="upload-review__group-toggle" aria-expanded={!collapsed[label]} aria-controls={'review-group-' + label.toLowerCase()} onClick={() => setCollapsed(current => ({ ...current, [label]: !current[label] }))}>
      <IconChevronDown size={15} /><span>{label}</span><span className="upload-review__group-count">{entries.length}</span>
    </button>
    <div id={'review-group-' + label.toLowerCase()} className="upload-review__list" inert={Boolean(collapsed[label])} aria-hidden={Boolean(collapsed[label])} role="listbox" aria-label={label + ' schematics'} onKeyDown={event => {
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault(); const next = Math.max(0, Math.min(ordered.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
      choose(ordered[next].id);
    }}>
      {entries.length ? entries.map(job => <button key={job.id} type="button" role="option" aria-selected={selected?.id === job.id} onClick={() => choose(job.id)} className={'upload-review__row' + (selected?.id === job.id ? ' is-selected' : '')} title={job.filename}>
        <span>{review.items[job.id]?.draft?.name || job.schematic?.name || job.filename}</span>
        <small className={'upload-review__status-label upload-review__status-label--' + statusColor(job)}>{job.deleted ? 'Deleted' : review.items[job.id]?.unavailable ? 'Unavailable' : review.items[job.id]?.pendingDelete ? 'Marked for deletion' : !uploadTerminal(job) ? job.stage : job.status === 'unconfirmed' ? 'Not confirmed' : job.status === 'canceled' ? 'Not processed' : job.status}{reviewDirty(review.items[job.id]) ? ' · Edited' : ''}</small>
      </button>) : <Text size="xs" c="dimmed">No items</Text>}
    </div>
  </section>;
  return <AppModal opened title="Review uploads" onClose={close} size="min(1180px, calc(100vw - 24px))" className="batch-review-modal">
    <div className="upload-review">
      <div className="upload-review__toolbar"><Button size="compact-sm" variant="subtle" className="upload-review__items-toggle" onClick={() => setItemsOpen(!itemsOpen)}>Items · {ordered.length}</Button>
      </div>
      <div className="upload-review__body">
        <aside className={'upload-review__sidebar' + (itemsOpen ? ' is-open' : '')} style={{ gridTemplateRows: `${groupTrack('Uploaded', uploaded)} ${groupTrack('Failed', failed)}` }}>{list('Uploaded', uploaded)}{list('Failed', failed)}</aside>
        <main className="upload-review__detail" aria-label="Selected schematic">
          {selected ? <>
            <Text size="xs" c="dimmed" className="upload-review__filename" title={selected.filename}>{selected.filename}</Text>
            {selected.schematic && !selected.deleted ? <>
              <div className="upload-review__top"><div className="upload-review__preview"><>{item?.baseline ? <ReviewPreview key={selected.id + ':' + item.baseline.version} job={{ ...selected, schematic: item.baseline.asset }} version={item.baseline.version} maxBytes={queue.maxFileBytes} /> : <div className="upload-review__preview-placeholder"><Loader size="sm" /></div>}</></div>
                <div className="upload-review__fields">
                  {item?.loading && !item.baseline ? <Loader size="sm" aria-label="Loading schematic details" /> : item?.draft ? <>
                    <TextInput label="Name" value={item.draft.name} onChange={event => editReviewItem(selected.id, { name: event.currentTarget.value })} disabled={!mutable} classNames={{ label: 'app-modal__field-label', input: 'app-modal__field-input' }} />
                    <Textarea label="Description" rows={4} maxLength={5000} value={item.draft.description} onChange={event => editReviewItem(selected.id, { description: event.currentTarget.value })} disabled={!mutable} classNames={{ label: 'app-modal__field-label', input: 'app-modal__field-input' }} />
                  </> : <Text size="sm">Details could not be loaded.</Text>}
                </div>
              </div>
              {item?.draft && <div className="upload-review__pickers">
                <TagsInput tags={item.draft.tagIds} setTags={tagIds => editReviewItem(selected.id, { tagIds })} disabled={!mutable} showManageLink={false} />
                {batch?.projectId === undefined && <CollectionsPicker label="Collections" value={item.draft.collections} collectionsData={collections.collectionOptions} disabled={!mutable || !item.baseline?.membershipsLoaded || Boolean(collections.collectionOptionsError)} updateSchematicCollections={value => editReviewItem(selected.id, { collections: value })} />}
              </div>}
              {queue.reviewContract !== 1 && <Diagnostic message="Saving changes is unavailable until the server is updated. You can still inspect these uploads." />}
              {item?.membershipError && <Group gap="xs"><Text size="xs" c="dimmed">Collections unavailable.</Text><Button variant="subtle" size="compact-xs" disabled={busy || item.loading} onClick={() => reload()}>Retry loading collections</Button></Group>}
              {collections.collectionOptionsError && <Group gap="xs"><Text size="xs" c="red">Collections unavailable.</Text><Button size="compact-xs" variant="subtle" onClick={() => void fetchCollectionOptions()}>Reload options</Button></Group>}
              {item?.pendingDelete && <Diagnostic message="Marked for deletion from Library and every collection. Finish applies this deletion; Undo keeps it." />}
              {permissions?.schematic?.remove_schematic && item?.baseline && <Button className="upload-review__delete" variant="default" size="compact-sm" leftSection={<IconTrash size={14} />} disabled={busy || Boolean(item.intent) || queue.reviewContract !== 1} onClick={() => toggleReviewDelete(selected.id)}>{item.pendingDelete ? 'Undo deletion' : 'Mark for deletion'}</Button>}
            </> : selected.deleted ? <Text>Schematic deleted from Library.</Text> : <div className="upload-review__failed">
              <Text fw={600}>Upload {uploadTerminal(selected) ? 'did not finish' : 'is being retried'}</Text>
              <Diagnostic message={selected.error || (uploadTerminal(selected) ? 'This file was not processed.' : selected.stage)} />
              {selected.retryable !== false && uploadTerminal(selected) && (hasUploadSource(selected.id) || selected.fingerprint) && <Button onClick={() => hasUploadSource(selected.id) ? void retry() : fileInput.current?.click()} loading={retrying} disabled={busy}>{hasUploadSource(selected.id) ? 'Retry' : 'Choose file to retry'}</Button>}
              {selected.retryable !== false && uploadTerminal(selected) && !hasUploadSource(selected.id) && !selected.fingerprint && <Text size="sm">The original file is no longer available. Start a new upload to try this file again.</Text>}
              {!uploadTerminal(selected) && <Text size="sm" role="status">{selected.stage}. You can close review while this runs.</Text>}
              <input ref={fileInput} type="file" hidden accept=".schem,.schematic,.zip" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void retry(file); }} />
            </div>}
            {item?.error && <Diagnostic message={item.error} />}
            {item?.error && !item.baseline && <Button variant="subtle" size="compact-sm" disabled={item.loading} onClick={() => reload()}>Reload details</Button>}
            {item?.conflict && <div className="upload-review__recovery">
              {item.latest ? <><Text size="xs">Current: {item.latest.name} · {item.latest.description}</Text><Group gap="xs"><Button size="compact-xs" variant="subtle" onClick={() => resolveReviewConflict(selected.id, false)}>Load current</Button><Button size="compact-xs" variant="subtle" onClick={() => resolveReviewConflict(selected.id, true)}>Reapply my changes</Button></Group></> : <Button size="compact-sm" variant="subtle" onClick={() => reload('compare')}>Compare current details</Button>}
            </div>}
            {item?.error && !item.intent && (reviewDirty(item) || item.pendingDelete) && <Button size="compact-xs" variant="subtle" disabled={busy} onClick={() => setConfirmation({ kind: 'discard', batchId: batch.id, jobId: selected.id })}>Discard this change</Button>}
            {(item?.warnings?.length || selected.warnings?.length) ? <Diagnostic message={[...(selected.warnings ?? []), ...(item?.warnings ?? [])].join(' ')} /> : null}
          </> : <Text>No upload results.</Text>}
        </main>
      </div>
      <div className="upload-review__status" role="status">
        {commit?.active && <><Progress value={commit.total ? commit.settled / commit.total * 100 : 100} size="xs" /><Text size="xs">Saving changes · {commit.settled}/{commit.total}. Closing review keeps this running.</Text></>}
        {error && <Text size="xs" c="red">{error}</Text>}
        {!error && !commit?.active && review.batches[batch.id]?.message && <Text size="xs">{review.batches[batch.id].message}</Text>}
      </div>
      <footer className="upload-review__footer"><Group gap="xs" className="upload-review__navigation">
        <Button variant="subtle" size="compact-sm" disabled={index <= 0} onClick={() => choose(ordered[index - 1].id)} leftSection={<IconChevronLeft size={15} />}>Previous</Button>
        <Text size="xs">{index < 0 ? 0 : index + 1}/{ordered.length}</Text>
        <Button variant="subtle" size="compact-sm" disabled={index >= ordered.length - 1} onClick={() => choose(ordered[index + 1].id)} rightSection={<IconChevronRight size={15} />}>Next</Button>
      </Group><Group gap="sm">{changes > 0 && <Text size="xs">{changes} changed</Text>}<Button onClick={startFinish} loading={busy} disabled={Boolean(queue.committingBatchId) || jobs.some(job => !uploadTerminal(job))}>Finish</Button></Group></footer>
    </div>
    <ActionConfirmModal opened={Boolean(confirmation)} onClose={() => setConfirmation(null)} onConfirm={confirm}
      title={confirmation?.kind === 'finish' ? 'Delete uploaded schematics?' : confirmation?.kind === 'retry' ? 'Retry an unconfirmed upload?' : 'Discard unsaved changes?'}
      description={confirmation?.kind === 'finish' ? 'Finish will delete ' + confirmation.deletes + ' uploaded schematics from Library and every collection, and save the other edits.' : confirmation?.kind === 'retry' ? 'The earlier save may already exist. Check Library first. Retry may report that the schematic already exists.' : 'Only unsaved edits and deletion marks will be discarded. Changes already saved remain in Library.'}
      confirmLabel={confirmation?.kind === 'finish' ? 'Delete and finish' : confirmation?.kind === 'retry' ? 'Retry' : 'Discard changes'} />
  </AppModal>;
}
