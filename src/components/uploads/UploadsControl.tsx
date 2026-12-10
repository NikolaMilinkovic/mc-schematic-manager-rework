import { Button, Group, Popover, Progress, RingProgress, Stack, Text } from '@mantine/core';
import { IconUpload, IconCheck, IconX } from '@tabler/icons-react';
import { openUploadReview, stopPendingUploads, uploadTerminal, useUploadQueueStore } from '../../store/upload_queue_store';
import { useUploadReviewStore } from '../../store/upload_review_store';
import UploadSummary from './UploadSummary';
import './uploads.scss';

export default function UploadsControl() {
  const state = useUploadQueueStore();
  const review = useUploadReviewStore();
  if (!state.batches.length) return null;
  const currentWork = state.work.filter(work => work.cycle === state.cycle);
  const cycleJobs = state.jobs.filter(job => currentWork.some(work => work.jobId === job.id));
  const count = { total: currentWork.length, settled: currentWork.filter(work => work.settled).length };
  const activeWork = state.work.find(work => !work.settled);
  const active = state.jobs.find(job => job.id === state.activeId) ?? state.jobs.find(job => job.id === activeWork?.jobId);
  const busy = state.work.some(work => !work.settled);
  const saving = Boolean(review.commit?.active);
  const label = busy ? 'Uploads ' + count.settled + '/' + count.total : saving ? 'Saving review ' + review.commit!.settled + '/' + review.commit!.total : 'Review uploads';
  const percent = busy ? (count.total ? count.settled / count.total * 100 : 100) : saving ? (review.commit!.total ? review.commit!.settled / review.commit!.total * 100 : 100) : 100;
  const attention = state.jobs.filter(job => job.status === 'failed' || job.status === 'unconfirmed' || job.warnings?.length).length;
  const open = () => {
    if (busy) useUploadQueueStore.setState({ panelOpen: !state.panelOpen });
    else openUploadReview(state.committingBatchId ?? state.batches[0].id);
  };
  const control = <button type="button" className="uploads-control" aria-label={busy ? `Uploads: ${count.settled} of ${count.total} finished` : label}
    aria-expanded={busy ? state.panelOpen : undefined} aria-controls={busy ? 'upload-progress-panel' : undefined} aria-haspopup={busy ? undefined : 'dialog'} onClick={open}>
    <span className="uploads-control__icon">{busy || saving ? <IconUpload size={18} /> : <IconCheck size={18} />}</span>
    <span className="uploads-control__label">{label}</span>
    <span className="uploads-control__compact">{busy ? `${count.settled}/${count.total}` : saving ? `${review.commit!.settled}/${review.commit!.total}` : attention || <IconCheck size={14} />}</span>
    <span className="uploads-control__ring"><RingProgress size={30} thickness={3} sections={[{ value: percent, color: attention ? 'orange' : 'green' }]} /></span>
    {attention > 0 && <span className="uploads-control__badge">{attention}</span>}
    {(busy || saving) && <span className="uploads-control__bar"><Progress value={percent} size={3} aria-label="Upload queue progress" /></span>}
  </button>;
  if (!busy) return control;
  return <Popover withRoles={false} opened={state.panelOpen} onChange={panelOpen => useUploadQueueStore.setState({ panelOpen })} position="bottom-end" trapFocus={false} returnFocus={false} width={360} shadow="md" zIndex={350}>
    <Popover.Target>{control}</Popover.Target>
    <Popover.Dropdown role="region" id="upload-progress-panel" aria-label="Upload progress" className="uploads-panel">
      <Stack gap="sm">
        <Group justify="space-between"><Text fw={600}>Uploads</Text><button type="button" className="ui-close-button" aria-label="Close upload progress" onClick={() => useUploadQueueStore.setState({ panelOpen: false })}><IconX size={18} /></button></Group>
        <Progress value={percent} aria-label="Batch upload progress" />
        <UploadSummary jobs={cycleJobs} />
        {active && <div className="uploads-panel__current">
          <Text size="sm">{active.filename} · {active.status === 'retry' ? 'Waiting before retry' : active.stage}</Text>
          {state.work.find(work => work.id === active.executionId)?.mode === 'manual' ? <Text size="xs" c="dimmed">Manual retry</Text> : active.attempt === 2 && <Text size="xs" c="dimmed">Retry 1 of 1</Text>}
        </div>}
        {saving && <Text size="sm" role="status">Saving review · {review.commit!.settled}/{review.commit!.total}. You can close this panel.</Text>}
        {busy && <Button variant="subtle" onClick={stopPendingUploads}>Stop after current file</Button>}
        <Text size="xs" c="dimmed">Uploads run while this app stays open. Reloading or closing the tab stops unfinished work.</Text>
        <div className="uploads-panel__batches">{state.batches.map(batch => {
          const jobs = state.jobs.filter(job => job.batchId === batch.id);
          const done = jobs.every(uploadTerminal);
          return <div key={batch.id} className="uploads-panel__batch">
            <Text size="sm" fw={600}>{batch.collections.map(collection => collection.collection_name).join(', ') || 'Library'}</Text>
            <UploadSummary jobs={jobs} />
            {(done || batch.notified) && <Button size="compact-sm" variant="subtle" onClick={() => openUploadReview(batch.id)}>Review uploads</Button>}
          </div>;
        })}</div>
      </Stack>
    </Popover.Dropdown>
  </Popover>;
}
