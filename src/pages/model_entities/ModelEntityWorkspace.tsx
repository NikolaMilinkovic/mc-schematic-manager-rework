import { useEffect, useRef, useState } from "react";
import { ActionIcon, Alert, Button, Group, Loader, Pagination, Select, Text, TextInput, Title, Tooltip } from "@mantine/core";
import { IconBox, IconEdit, IconTrash, IconSearch, IconLayoutGrid, IconLayoutRows, IconChevronLeft } from "@tabler/icons-react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useUserStore } from "../../store/user_store";
import { usePlatformStore, platformIdentity } from "../../store/platform_store";
import { modelEntityPermission, modelEntityReturnPath, parseModelEntity, type ModelEntity } from "../../lib/modelEntityContracts";
import { projectPermission } from "../../lib/projectContracts";
import ActionConfirmModal from "../../components/actionConfirmModal/ActionConfirmModal";
import EntityUploadRecovery from "./EntityUploadRecovery";
import { importDrop, parentFolders } from "./entityFileImport";
import type { SelectedFile } from "./entityFiles";
import EntityAttachments from "./EntityAttachments";
import ModelEntityEditor from "./ModelEntityEditor";
import { getModelEntity, modelRequest } from "./modelEntityApi";
import "../browse_schematics/browse-schematics.scss";
import "../browse_schematics/components/schematic-card.scss";
import "../browse_schematics/components/schematic-row.scss";
import "./model-entities.scss";

type Result = { key: string; rows: ModelEntity[]; total: number; detail?: ModelEntity; error?: string };

export default function ModelEntityWorkspace({ projectId }: { projectId?: string }) {
  const user = useUserStore(state => state.activeUser);
  const [uploadDirectory, setUploadDirectory] = useState("");
  const importLimits = usePlatformStore(state => state.fileLimits);
  const filesEnabled = usePlatformStore(state => state.assetFilesEnabled);
  const { assetId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [searchDraft, setSearchDraft] = useState(params.get("search") ?? "");
  const [result, setResult] = useState<Result | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [editor, setEditor] = useState<ModelEntity | "new" | null>(null);
  const [importSkipped, setImportSkipped] = useState(0);
  const [importedFolders, setImportedFolders] = useState<string[]>([]);
  const [droppedFiles, setDroppedFiles] = useState<File[]>([]);
  const [recoveredJobs, setRecoveredJobs] = useState<SelectedFile[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ModelEntity | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const mounted = useRef(false);
  const [identity] = useState(platformIdentity);
  const canRead = modelEntityPermission(user, "read");
  const query = new URLSearchParams({ project: projectId ?? "all", page: params.get("page") ?? "1", limit: "24", sort: params.get("sort") ?? "newest" });
  for (const name of ["search"]) if (params.get(name)) query.set(name, params.get(name)!);
  const requestQuery = query.toString();
  const key = `${assetId ?? requestQuery}:${refresh}`;
  const rowsView = params.get("display") === "rows";
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!canRead) return;
    let canceled = false;
    const work = assetId ? getModelEntity(assetId).then(detail => ({ key, detail, rows: [], total: 1 }))
      : modelRequest(`/model-entities?${requestQuery}`).then(data => {
        const listing = data as { assets: unknown[]; total: number };
        if (!Array.isArray(listing.assets) || !Number.isSafeInteger(listing.total) || listing.total < 0) throw new Error("Invalid asset list response.");
        return { key, rows: listing.assets.map(parseModelEntity), total: listing.total };
      });
    void work.then(value => { if (!canceled) setResult(value); }).catch(error => {
      if (!canceled) setResult({ key, rows: [], total: 0, error: error.message || "Could not load assets." });
    });
    return () => { canceled = true; };
  }, [assetId, requestQuery, key, canRead]);
  useEffect(() => {
    if (searchDraft.trim() === (params.get("search") ?? "")) return;
    const timer = window.setTimeout(() => {
      setParams(current => {
        const next = new URLSearchParams(current);
        if (searchDraft.trim()) next.set("search", searchDraft.trim()); else next.delete("search");
        next.delete("page");
        return next;
      }, { replace: true });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchDraft, params, setParams]);
  useEffect(() => {
    const restore = () => setSearchDraft(new URLSearchParams(window.location.search).get("search") ?? "");
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  function filter(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value); else next.delete(name);
    if (name !== "page" && name !== "display") next.delete("page");
    setParams(next);
  }
  function open(asset: ModelEntity) {
    navigate(`/library/models-entities/${asset._id}`, { state: { returnTo: location.pathname + location.search } });
  }
  async function remove() {
    if (!deleting || busy) return;
    setBusy(true);
    setDeleteError(null);
    try {
      const data = await modelRequest(`/model-entities/${deleting._id}`, "DELETE", { expected_revision: deleting.revision }) as { deleted?: boolean; asset_id?: string };
      if (data.deleted !== true || data.asset_id !== deleting._id) throw new Error("Deletion result is unconfirmed. Reload before continuing.");
      if (!mounted.current || identity !== platformIdentity()) return;
      setDeleting(null);
      if (assetId) navigate(modelEntityReturnPath(location.state?.returnTo, deleting.project_id));
      else setRefresh(value => value + 1);
    } catch (error) {
      if (mounted.current && identity === platformIdentity()) setDeleteError(error instanceof Error ? error.message : "Could not delete asset.");
    } finally { if (mounted.current && identity === platformIdentity()) setBusy(false); }
  }
  function actions(asset: ModelEntity, image = false) {
    return <Group gap={image ? 2 : 8} wrap="nowrap" className={image ? "model-entities__image-actions" : undefined}>
      {(["edit", "delete"] as const).filter(action => modelEntityPermission(user, action)).map(action => {
        const label = action === "edit" ? "Edit asset" : "Delete asset";
        const icon = action === "edit" ? <IconEdit size={18} /> : <IconTrash size={18} />;
        const click = () => {
          if (action === "edit") { setUploadDirectory(""); setAttaching(false); setImportSkipped(0); setImportedFolders([]); setDroppedFiles([]); setRecoveredJobs([]); setEditor(asset); }
          else { setDeleting(asset); setDeleteError(null); }
        };
        return <Tooltip key={action} label={label} withArrow>
          {image ? <button type="button" aria-label={label} className="model-entities__image-action" onClick={click}>{icon}</button> :
            <button type="button" aria-label={label} className={`entity-icon-button${action === "delete" ? " entity-icon-button--danger" : ""}`} onClick={click}>{icon}</button>}
        </Tooltip>;
      })}
    </Group>;
  }
  const ready = result?.key === key;
  const detail = ready ? result.detail : undefined;
  useEffect(() => {
    let canceled = false;
    const allowed = detail ? modelEntityPermission(user, "edit") : modelEntityPermission(user, "create") && modelEntityPermission(user, "edit");
    const isFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
    const over = (event: DragEvent) => {
      if (!isFiles(event)) return;
      event.preventDefault();
      if (allowed && !document.querySelector('[role="dialog"]')) setDragging(true);
    };
    const clear = () => setDragging(false);
    const leave = (event: DragEvent) => { if (!event.relatedTarget) clear(); };
    const drop = async (event: DragEvent) => {
      if (!isFiles(event)) return;
      event.preventDefault(); clear();
      if (document.querySelector('[role="dialog"]')) return;
      event.stopPropagation();
      if (!allowed || (assetId && !detail)) { setDropError("You do not have permission to attach files here."); return; }
      const directory = (event.target instanceof Element ? event.target.closest("[data-entity-folder]")?.getAttribute("data-entity-folder") : null) ?? "";
      try {
        const selected = await importDrop(event.dataTransfer!, directory, { maxFiles: importLimits.max_files_per_asset, maxBytes: importLimits.max_file_bytes, maxTotal: importLimits.max_asset_bytes, existingFiles: detail?.attachments?.map(file => file.path), existingFolders: [...(detail?.folders ?? []), ...(detail?.attachments ?? []).flatMap(file => parentFolders(file.path))] });
        if (canceled || document.querySelector('[role="dialog"]') || (!selected.jobs.length && !selected.folders.length && !selected.skipped)) return;
        setDropError(null); setImportSkipped(selected.skipped ?? 0); setRecoveredJobs(selected.jobs); setImportedFolders(selected.folders); setDroppedFiles(selected.jobs.map(job => job.file)); setUploadDirectory(directory); setAttaching(Boolean(detail)); setEditor(detail ?? "new");
      } catch (error) { if (!canceled) setDropError(error instanceof Error ? error.message : "Could not read dropped folders."); }
    };
    window.addEventListener("dragenter", over, true);
    window.addEventListener("dragover", over, true);
    window.addEventListener("dragleave", leave, true);
    window.addEventListener("drop", drop, true);
    window.addEventListener("dragend", clear); window.addEventListener("blur", clear);
    return () => {
      canceled = true;
      window.removeEventListener("dragenter", over, true); window.removeEventListener("dragover", over, true);
      window.removeEventListener("dragleave", leave, true); window.removeEventListener("drop", drop, true);
      window.removeEventListener("dragend", clear); window.removeEventListener("blur", clear);
    };
  }, [assetId, detail, user, importLimits]);
  return <section className={`model-entities${assetId ? " model-entities--detail" : ""}`} aria-label="Models & Entities">
    {dragging && <div className="library__file-drop" role="status"><strong>{detail ? "Drop files to attach" : "Drop files to create one asset"}</strong><span>Review file paths and previews before saving</span></div>}
    {dropError && <Alert color="red" role="alert">{dropError}</Alert>}
    {!canRead ? <Alert role="alert">You do not have permission to view models or entities.</Alert> : <>
      {assetId ? <>
        <div className="model-entities__detail-header">
          <Tooltip label="Back to assets" withArrow><Link aria-label="Back to assets" className="entity-icon-button" to={modelEntityReturnPath(location.state?.returnTo, detail?.project_id)}><IconChevronLeft size={20} /></Link></Tooltip>
          {detail && <>
            <Group gap={8} wrap="nowrap" className="model-entities__detail-actions">{modelEntityPermission(user, "edit") && <Button variant="subtle" className="ui-button-template ui-button-template--surface" onClick={() => { setUploadDirectory(""); setImportSkipped(0); setImportedFolders([]); setDroppedFiles([]); setRecoveredJobs([]); setAttaching(true); setEditor(detail); }}>Add files</Button>}{actions(detail)}</Group>
          </>}
        </div>
        {detail && <div className="model-entities__detail-body">
          {detail.description && <Text className="model-entities__description">{detail.description}</Text>}
          {filesEnabled && modelEntityPermission(user, "edit") && <EntityUploadRecovery key={`${detail._id}:${detail.revision}`} assetId={detail._id} onChanged={() => setRefresh(value => value + 1)} onResume={job => { setRecoveredJobs([job]); setImportSkipped(0); setImportedFolders([]); setDroppedFiles([]); setAttaching(true); setEditor(detail); }} />}
          <EntityAttachments onPathsChanged={(changes, nextRevision, nextFolders) => setResult(previous => {
            if (!previous?.detail || previous.detail._id !== detail._id || previous.detail.revision + 1 !== nextRevision) return previous;
            return { ...previous, detail: { ...previous.detail, revision: nextRevision, ...(nextFolders ? { folders: nextFolders } : {}), attachments: previous.detail.attachments?.map(file => ({ ...file, path: changes.find(change => change.attachment_id === file._id)?.path ?? file.path })) } };
          })} assetId={detail._id} name={detail.name} folders={detail.folders ?? []} revision={detail.revision} attachments={detail.attachments ?? []} canDownload={modelEntityPermission(user, "download")} canEdit={modelEntityPermission(user, "edit")} onRemoved={() => setRefresh(value => value + 1)} onAddFiles={directory => { setUploadDirectory(directory); setImportSkipped(0); setImportedFolders([]); setDroppedFiles([]); setRecoveredJobs([]); setAttaching(true); setEditor(detail); }} />
        </div>}
      </> : <>
        <Group justify="space-between"><Title order={2}>Models &amp; Entities</Title>
          {modelEntityPermission(user, "create") && <Button variant="subtle" className="ui-button-template ui-button-template--surface" onClick={() => { setImportSkipped(0); setImportedFolders([]); setDroppedFiles([]); setRecoveredJobs([]); setAttaching(false); setEditor("new"); }}>New asset</Button>}
        </Group>
        <div className="model-entities__filters">
          <TextInput aria-label="Search assets" placeholder="Search models and entities" value={searchDraft} onChange={event => setSearchDraft(event.currentTarget.value)} leftSection={<IconSearch size={16} />} classNames={{ input: "ui-input-template" }} />

          <Select aria-label="Sort assets" value={params.get("sort") ?? "newest"} allowDeselect={false} data={[{ value: "newest", label: "Newest first" }, { value: "updated", label: "Recently updated" }, { value: "name", label: "Name" }]} onChange={value => filter("sort", value ?? "newest")} classNames={{ input: "ui-input-template" }} />
          <Group gap={4} wrap="nowrap" className="browse-schematics__layout-toggle">
            {([false, true] as const).map(rows => <Tooltip key={String(rows)} label={rows ? "Show as rows" : "Show as cards"} withArrow position="bottom">
              <ActionIcon variant="default" radius="sm" aria-label={rows ? "Show asset rows" : "Show asset cards"} aria-pressed={rowsView === rows} className={`browse-schematics__view-toggle-btn${rowsView === rows ? " browse-schematics__view-toggle-btn--active" : ""}`} onClick={() => filter("display", rows ? "rows" : "")}>
                {rows ? <IconLayoutRows size={16} /> : <IconLayoutGrid size={16} />}
              </ActionIcon>
            </Tooltip>)}
          </Group>

        </div>
        {ready && !result.error && (result.rows.length ? <div className={rowsView ? "model-entities__rows" : "model-entities__cards"}>
          {result.rows.map(asset => rowsView ? <article key={asset._id} className="schematic-row model-entities__row">
            <button type="button" className="model-entities__open" onClick={() => open(asset)} aria-label={`Open ${asset.name}`}>
              <span className="model-entities__placeholder"><IconBox size={28} aria-hidden /></span>
              <span className="model-entities__summary"><strong>{asset.name}</strong></span>
            </button>
            {actions(asset)}
          </article> : <article key={asset._id} className="schematic-card schematic-card--clickable model-entities__card">
            <button type="button" className="schematic-card__primary" onClick={() => open(asset)} aria-label={`Open ${asset.name}`} />
            <div className="schematic-card__image-wrap model-entities__image">
              <span className="model-entities__placeholder"><IconBox size={48} aria-hidden /></span>
              {actions(asset, true)}
            </div>
            <div className="model-entities__summary"><strong className="schematic-card__title">{asset.name}</strong></div>
          </article>)}
        </div> : <div className="model-entities__empty"><IconBox size={38} aria-hidden /><Title order={3}>No assets found</Title><Text c="dimmed">Create a planned model or entity, or change your filters.</Text></div>)}
        {ready && !result.error && result.total > 24 && <Pagination value={Number(params.get("page") ?? 1)} total={Math.ceil(result.total / 24)} onChange={value => filter("page", String(value))} />}
      </>}
      {!ready && !assetId && <Loader aria-label="Loading assets" />}
      {ready && result.error && <Alert color="red" role="alert">{result.error}<Button variant="subtle" className="ui-button-template ui-button-template--surface" onClick={() => setRefresh(value => value + 1)}>Retry</Button></Alert>}
    </>}
    {editor && <ModelEntityEditor initialSkipped={importSkipped} initialFolders={importedFolders} initialDirectory={uploadDirectory} initialJobs={recoveredJobs} initialFiles={droppedFiles} attachOnly={attaching} asset={editor === "new" ? null : editor} projectId={projectId} canChooseProject={projectPermission(user, "read")} onClose={() => setEditor(null)} onSaved={asset => {
      setEditor(null);
      if (assetId === asset._id) setRefresh(value => value + 1);
      else navigate(`/library/models-entities/${asset._id}`, { state: { returnTo: location.pathname + location.search } });
    }} />}
    {deleting && <ActionConfirmModal opened title="Delete asset" description={`Delete ${deleting.name}? This removes the asset and schedules its unreferenced files for cleanup.`} confirmLabel="Delete asset" isLoading={busy} error={deleteError} onClose={() => { if (!busy) setDeleting(null); }} onConfirm={() => void remove()} />}
  </section>;
}
