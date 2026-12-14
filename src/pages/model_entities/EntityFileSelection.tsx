import { useCallback, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { Alert, Button, FileButton, Group, Text, Tooltip } from "@mantine/core";
import { IconFilePlus, IconFolderPlus, IconTrash } from "@tabler/icons-react";
import { type SelectedFile } from "./entityFiles";
import { importDrop, importFiles, prepareImport, validateImport, type FileImport } from "./entityFileImport";
import EntityFileSplit from "./EntityFileSplit";
import EntityFilePreview from "./EntityFilePreview";

function LocalPreview({ job }: { job: SelectedFile }) {
  const load = useCallback(async () => job.file, [job.file]);
  return <EntityFilePreview key={job.id} name={job.file.name} size={job.file.size} load={load} />;
}
export default function EntityFileSelection({ jobs, setJobs, disabled, maxFiles, maxBytes, maxTotal, onCancel, folders, setFolders, onReadingChange, initialDirectory = "", existingFiles, existingFolders, skipped, onSkipped, actions }: {
  initialDirectory?: string; existingFiles: string[]; existingFolders: string[]; skipped: number; onSkipped: (count: number) => void; actions: ReactNode;
  folders: string[]; setFolders: Dispatch<SetStateAction<string[]>>; onReadingChange: (reading: boolean) => void;
  jobs: SelectedFile[]; setJobs: Dispatch<SetStateAction<SelectedFile[]>>; disabled: boolean;
  onCancel: (job: SelectedFile) => Promise<void>;
  maxFiles: number; maxBytes: number; maxTotal: number;
}) {
  const [selected, setSelected] = useState(jobs[0]?.id);
  const [error, setError] = useState<string | null>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const [reading, setReading] = useState(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const limits = { maxFiles, maxBytes, maxTotal, existingFiles: [...existingFiles, ...jobs.map(job => job.path)], existingFolders: [...existingFolders, ...folders] };
  function add(selection: FileImport) {
    if (disabled) return;
    try {
      const added = prepareImport(selection, limits.existingFiles, limits.existingFolders);
      const nextFolders = [...new Set([...folders, ...added.folders])];
      validateImport([...jobs, ...added.jobs], nextFolders, limits);
      setJobs(current => [...current, ...added.jobs]); setFolders(nextFolders);
      if (!jobs.length) setSelected(added.jobs[0]?.id);
      onSkipped(added.skipped ?? 0); setError(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not import folder contents."); }
  }
  function choose(files: File[]) {
    if (disabled || reading) return;
    try { add(importFiles(files, initialDirectory, limits)); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Could not read selected folders."); }
  }
  const job = jobs.find(value => value.id === selected) ?? jobs[0];
  return <>
    <section className="entity-files entity-import__workspace" aria-label="Selected files" onDragOver={event => {
      if (event.dataTransfer.types.includes("Files")) event.preventDefault();
    }} onDrop={async event => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault(); event.stopPropagation();
      if (disabled || reading) return;
      const pending = importDrop(event.dataTransfer, initialDirectory, limits);
      setReading(true); onReadingChange(true);
      try { const selection = await pending; if (mounted.current) add(selection); }
      catch (caught) { if (mounted.current) setError(caught instanceof Error ? caught.message : "Could not read dropped folders."); }
      finally { if (mounted.current) { setReading(false); onReadingChange(false); } }
    }}>
      {error && <Alert color="red">{error}</Alert>}
      {!jobs.length ? <div className="entity-files__drop">{skipped && !folders.length ? "No new files to import. Existing paths were skipped." : "Drop files or folders here to import them."}</div> : <EntityFileSplit list={jobs.map(value => <button type="button" key={value.id} className="entity-files__item" aria-label={value.path} aria-pressed={job?.id === value.id} onClick={() => setSelected(value.id)}>
        <strong title={value.path}>{value.file.name}</strong><span>{Math.ceil(value.file.size / 1024)} KB · {{ queued: "Queued", uploading: "Uploading", attached: "Uploaded", failed: "Failed", unknown: "Unconfirmed", skipped: "Skipped" }[value.state]}</span>
      </button>)} preview={job && <div className="entity-files__preview entity-import__preview">
        <header><Text fw={600}>{job.file.name}</Text><Text size="sm" c="dimmed">{job.path} · {Math.ceil(job.file.size / 1024)} KB</Text></header>
        {job.error && <Alert color="red">{job.error}</Alert>}
        <LocalPreview job={job} />
      </div>} />}
    </section>
    <footer className="entity-import__footer">
      <Group gap="xs" className="entity-import__pickers">
        <FileButton multiple onChange={choose}>{props => <Button {...props} size="xs" variant="subtle" leftSection={<IconFilePlus size={16} />} className="ui-button-template ui-button-template--surface" disabled={disabled || reading}>Choose files</Button>}</FileButton>
        <input ref={node => { folderInput.current = node; node?.setAttribute("webkitdirectory", ""); }} type="file" multiple hidden aria-label="Choose folder" disabled={disabled || reading} onChange={event => { choose([...event.currentTarget.files ?? []]); event.currentTarget.value = ""; }} />
        <Button size="xs" variant="subtle" leftSection={<IconFolderPlus size={16} />} className="ui-button-template ui-button-template--surface" disabled={disabled || reading} onClick={() => folderInput.current?.click()}>Choose folder</Button>
        {job && job.state !== "attached" && <Tooltip label={job.intent ? "Cancel selected upload" : "Remove selected file"} withArrow><button type="button" className="entity-icon-button entity-icon-button--danger" aria-label={job.intent ? "Cancel selected upload" : "Remove selected file"} disabled={disabled} onClick={() => void onCancel(job).catch(caught => setError(caught.message))}><IconTrash size={16} /></button></Tooltip>}
      </Group>
      {skipped > 0 && <Text className="entity-import__status" size="xs" c="dimmed" role="status">Skipped {skipped} existing {skipped === 1 ? "file" : "files"}</Text>}
      <Group gap="xs" wrap="nowrap" className="entity-import__actions">{actions}</Group>
    </footer>
  </>;
}
