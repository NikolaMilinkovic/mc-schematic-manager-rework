import { useEffect, useRef, useState, type FormEvent } from "react";
import { Alert, Button, Group, Stack, Textarea, TextInput } from "@mantine/core";
import AppModal from "../../components/appModal/AppModal";
import ProjectDestination from "../projects/ProjectDestination";
import { useUserStore } from "../../store/user_store";
import { parseModelEntity, modelEntityPermission, type ModelEntity, type ModelEntityFields } from "../../lib/modelEntityContracts";
import { createIntent, getModelEntity, modelRequest } from "./modelEntityApi";
import { parentFolders, prepareImport, validateImport } from "./entityFileImport";
import EntityFileSelection from "./EntityFileSelection";
import { selectFiles, uploadFile, type SelectedFile } from "./entityFiles";
import { usePlatformStore } from "../../store/platform_store";
import { platformIdentity } from "../../store/platform_store";

export default function ModelEntityEditor({ asset, projectId, canChooseProject, initialFiles = [], initialJobs = [], initialFolders = [], initialSkipped = 0, attachOnly = false, initialDirectory = "", onClose, onSaved }: {
  asset: ModelEntity | null;
  initialFiles?: File[];
  initialJobs?: SelectedFile[];
  initialFolders?: string[];
  initialSkipped?: number;
  attachOnly?: boolean;
  initialDirectory?: string;
  projectId?: string;
  canChooseProject: boolean;
  onClose: () => void;
  onSaved: (asset: ModelEntity) => void;
}) {
  const [initialIntent] = useState(() => {
    const pending = createIntent();
    return !asset || pending?.saved?._id === asset._id ? pending : null;
  });
  const [initialSelection] = useState(() => prepareImport({ jobs: initialJobs.length ? initialJobs : initialIntent?.files ?? selectFiles(initialFiles, initialDirectory), folders: initialIntent?.folders ?? initialFolders, skipped: initialSkipped }, asset?.attachments?.map(file => file.path), [...(asset?.folders ?? []), ...(asset?.attachments ?? []).flatMap(file => parentFolders(file.path))]));
  const [jobs, setJobs] = useState<SelectedFile[]>(initialSelection.jobs);
  const [folders, setFolders] = useState<string[]>(initialSelection.folders);
  const [skipped, setSkipped] = useState(initialSelection.skipped ?? 0);
  const [readingFiles, setReadingFiles] = useState(false);
  const [savedAsset, setSavedAsset] = useState<ModelEntity | null>(initialIntent?.saved ?? (attachOnly ? asset : null));
  const user = useUserStore(state => state.activeUser);
  const canAttach = modelEntityPermission(user, "edit");
  const filesEnabled = usePlatformStore(state => state.assetFilesEnabled);
  const limits = usePlatformStore(state => state.fileLimits);
  const initial: ModelEntityFields = initialIntent?.fields ?? {
    name: asset?.name ?? (initialFolders[0]?.split("/")[0] ?? initialFiles[0]?.name.replace(/(?:\.(?:geo|animation|entity|animation_controllers|render_controllers))?\.[^.]+$/i, "").replace(/_/g, " ") ?? ""), description: asset?.description ?? "", kind: asset?.kind ?? "entity",
  };
  const [fields, setFields] = useState(initial);
  const [destination, setDestination] = useState((initialIntent ? initialIntent.project_id ?? "none" : projectId ?? "none"));
  const [expectedRevision, setExpectedRevision] = useState(asset?.revision ?? 0);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [uncertainCreate, setUncertainCreate] = useState(Boolean(initialIntent));
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(false);
  const [identity] = useState(platformIdentity);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const current = () => mounted.current && identity === platformIdentity();
  const frozen = busy || uncertainCreate || Boolean(savedAsset);
  function close() {
    if (busy) return;
    createIntent(null);
    onClose();
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || readingFiles || blocked || !current()) return;
    if (jobs.length && !filesEnabled) { setError("File storage is unavailable. Your selected files are retained; try again when storage is ready."); return; }
    try { validateImport(jobs, folders, { maxFiles: limits.max_files_per_asset, maxBytes: limits.max_file_bytes, maxTotal: limits.max_asset_bytes }); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Invalid folder contents."); return; }
    setBusy(true);
    setError(null);
    let saved = savedAsset;
    let intent = asset ? initialIntent : createIntent();
    if (!asset && !intent) {
      intent = { key: crypto.randomUUID(), fields: { ...fields, name: fields.name.trim(), description: fields.description.trim() }, project_id: destination === "none" ? null : destination, files: jobs, folders };
      createIntent(intent);
    }
    if (intent) { intent.files = jobs; intent.folders = folders; }
    try {
      if (!saved) {
        const data = await modelRequest(asset ? `/model-entities/${asset._id}` : "/model-entities", asset ? "PATCH" : "POST",
          asset ? { ...fields, expected_revision: expectedRevision } : { ...intent!.fields, project_id: intent!.project_id },
          asset ? undefined : { "Idempotency-Key": intent!.key });
        saved = parseModelEntity(asset ? data : (data as { asset: unknown }).asset);
        if (!current()) return;
        setSavedAsset(saved);
        if (intent) { intent.saved = saved; intent.files = jobs; createIntent(intent); }
      } else {
        // An explicit retry reloads the authoritative revision; stored uploads retain their intent.
        saved = await getModelEntity(saved._id);
      }
      const prepared = prepareImport({ jobs, folders }, saved.attachments?.map(file => file.path), [...(saved.folders ?? []), ...(saved.attachments ?? []).flatMap(file => parentFolders(file.path))]);
      const workJobs = prepared.jobs;
      if (prepared.skipped) { setSkipped(value => value + prepared.skipped!); setJobs(workJobs); }
      if (intent) intent.files = workJobs;
      let nextRevision = saved.revision;
      const knownFolders = new Set([...(saved.folders ?? []), ...(saved.attachments ?? []).flatMap(file => parentFolders(file.path))].map(path => path.toLowerCase()));
      // Creating deepest paths first also persists their parents. Retry reloads skip confirmed folders.
      for (const path of [...prepared.folders].sort((a, b) => b.split("/").length - a.split("/").length)) {
        if (knownFolders.has(path.toLowerCase())) continue;
        const result = await modelRequest(`/model-entities/${saved._id}/folders`, "POST", { path, expected_revision: nextRevision }) as { asset_id: string; path: string; revision: number };
        if (result.asset_id !== saved._id || result.path !== path || result.revision !== nextRevision + 1) throw new Error("Folder creation is unconfirmed. Reload and retry to recover it.");
        if (!current()) return;
        nextRevision = result.revision;
        for (const folder of [...parentFolders(path), path]) knownFolders.add(folder.toLowerCase());
      }
      for (let index = 0; index < workJobs.length; index++) {
        const job = workJobs[index];
        if (job.state === "attached" || job.state === "skipped") continue;
        try {
          nextRevision = await uploadFile(saved._id, nextRevision, job, updated => {
            Object.assign(job, updated);
            if (intent) intent.files = workJobs;
            if (current()) setJobs([...workJobs]);
          });
        } catch (caught) {
          const code = (caught as { code?: string }).code;
          if (code === "ASSET_PATH_CONFLICT" || code === "MODEL_ENTITY_REVISION_CONFLICT") {
            const fresh = await getModelEntity(saved._id), path = job.path.toLowerCase();
            const duplicate = (fresh.attachments ?? []).some(file => file.path.toLowerCase() === path || file.path.toLowerCase().startsWith(path + "/") || path.startsWith(file.path.toLowerCase() + "/")) || (fresh.folders ?? []).some(folder => folder.toLowerCase() === path || folder.toLowerCase().startsWith(path + "/"));
            if (code === "ASSET_PATH_CONFLICT" || duplicate) {
              if (job.uploadId) await modelRequest(`/asset-uploads/${job.uploadId}`, "DELETE");
              if (!current()) return;
              nextRevision = fresh.revision; Object.assign(job, { state: "skipped", error: undefined });
              setSkipped(value => value + 1); setJobs([...workJobs]); continue;
            }
          }
          Object.assign(job, { state: "unknown", error: caught instanceof Error ? caught.message : "Upload failed. Check status before retrying." });
          if (current()) setJobs([...workJobs]);
          throw caught;
        }
      }
      if (!current()) return;
      if (!asset || initialIntent) createIntent(null);
      onSaved(jobs.length || folders.length ? await getModelEntity(saved._id) : saved);
    } catch (caught) {
      if (!current()) return;
      const failure = caught as { message?: string; status?: number; uncertain?: boolean };
      if (!saved && !asset) {
        const unknown = failure.uncertain || failure.status === undefined;
        if (!unknown) createIntent(null);
        setUncertainCreate(Boolean(unknown));
      } else if (!saved) setBlocked(true);
      setError(failure.message || "Could not save asset.");
    } finally { if (current()) setBusy(false); }
  }
  async function reloadRevision() {
    if (!asset || busy) return;
    setBusy(true);
    try {
      const fresh = await getModelEntity(asset._id);
      if (!current()) return;
      setExpectedRevision(fresh.revision);
      setBlocked(false);
      setError("Latest revision loaded. Review your draft before saving again.");
    } catch (caught) { if (current()) setError(caught instanceof Error ? caught.message : "Could not reload asset."); }
    finally { if (current()) setBusy(false); }
  }
  const showFiles = !asset || attachOnly || jobs.length > 0 || folders.length > 0;
  const fileReview = attachOnly || jobs.length > 0 || folders.length > 0 || skipped > 0;
  const actions = <>
    <Button variant="subtle" className="ui-button-template ui-button-template--surface" disabled={busy} onClick={close}>Cancel</Button>
    <Button type="submit" className="ui-button-template ui-button-template--accent" loading={busy} disabled={blocked || !fields.name.trim() || (attachOnly && !jobs.length && !folders.length) || readingFiles}>{savedAsset && (jobs.length || folders.length) ? error ? "Reload and retry files" : jobs.length ? "Upload files" : "Add folders" : attachOnly ? "Upload files" : jobs.length ? "Save asset and files" : folders.length ? "Save asset and folders" : "Save asset"}</Button>
  </>;
  const existing = savedAsset ?? asset;
  return <AppModal opened onClose={close} busy={busy} size={fileReview ? "xl" : undefined} className={fileReview ? "entity-import-modal" : undefined} title={attachOnly || savedAsset ? "Add files to asset" : asset ? "Edit asset" : "Create asset"}>
    <form onSubmit={event => void save(event)} className={`entity-editor__form${fileReview ? " entity-editor__form--files" : ""}`}>
      {error && <Alert color="red" role="alert">{error}</Alert>}
      {uncertainCreate && <Alert>Creation result is unconfirmed. Retry the same details to recover the saved asset.</Alert>}
      {blocked && <Button variant="subtle" className="ui-button-template ui-button-template--surface" loading={busy} onClick={() => void reloadRevision()}>Reload latest revision</Button>}
      {!attachOnly && !savedAsset && <Stack className="entity-editor__metadata">
        <TextInput label="Name" required maxLength={120} value={fields.name} disabled={frozen} data-autofocus
          classNames={{ label: "app-modal__field-label", input: "app-modal__field-input" }}
          onChange={event => setFields({ ...fields, name: event.currentTarget.value })} />
        <Textarea label="Description" maxLength={4000} minRows={3} autosize maxRows={6} value={fields.description} disabled={frozen}
          classNames={{ label: "app-modal__field-label", input: "app-modal__field-input" }}
          onChange={event => setFields({ ...fields, description: event.currentTarget.value })} />
        {!asset && canChooseProject && <ProjectDestination value={destination} onChange={setDestination} disabled={frozen} />}
      </Stack>}
      {savedAsset && error && <Alert>Asset is saved. Confirmed files and folders are kept. Retry imports only the remaining items.</Alert>}
      {showFiles ? <EntityFileSelection actions={actions} skipped={skipped} onSkipped={count => setSkipped(value => value + count)} existingFiles={existing?.attachments?.map(file => file.path) ?? []} existingFolders={[...(existing?.folders ?? []), ...(existing?.attachments ?? []).flatMap(file => parentFolders(file.path))]} folders={folders} setFolders={setFolders} onReadingChange={setReadingFiles} initialDirectory={initialDirectory} jobs={jobs} setJobs={setJobs} disabled={busy || !canAttach} maxFiles={limits.max_files_per_asset} maxBytes={limits.max_file_bytes} maxTotal={limits.max_asset_bytes} onCancel={async job => {
        if (job.uploadId) await modelRequest(`/asset-uploads/${job.uploadId}`, "DELETE");
        setJobs(current => {
          const remaining = current.filter(value => value.id !== job.id);
          const pending = createIntent(); if (pending) pending.files = remaining;
          return remaining;
        });
      }} /> : <Group justify="flex-end">{actions}</Group>}
    </form>
  </AppModal>;
}
