import { uploadCounts, type UploadJob } from '../../store/upload_queue_store';

export default function UploadSummary({ jobs }: { jobs: UploadJob[] }) {
  const count = uploadCounts(jobs);
  const entries = [
    { label: 'Uploaded', value: count.uploaded, status: 'uploaded' },
    { label: 'Failed', value: count.failed, status: 'failed' },
    { label: 'Not confirmed', value: count.unconfirmed, status: 'pending' },
    { label: 'Not processed', value: count.canceled, status: 'neutral' },
    { label: 'Deleted', value: count.deleted, status: 'neutral' },
  ].filter(entry => entry.value > 0 || entry.status === 'uploaded');
  return <dl className="upload-summary" aria-label="Upload results">
    {entries.map(entry => <div key={entry.label} className={'upload-summary__entry upload-summary__entry--' + entry.status}>
      <dt>{entry.label}</dt><dd>{entry.value}</dd>
    </div>)}
  </dl>;
}
