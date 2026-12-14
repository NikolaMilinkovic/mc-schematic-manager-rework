import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { Alert, Button, Group, Text, Tooltip } from "@mantine/core";
import { IconDownload } from "@tabler/icons-react";
import ActionConfirmModal from "../../components/actionConfirmModal/ActionConfirmModal";
import { loadAssetFiles } from "./assetFileBundle";
import { usePlatformStore, platformIdentity } from "../../store/platform_store";
import EntityFileTree from "./EntityFileTree";
import EntityFileSplit from "./EntityFileSplit";
import EntityFilePreview from "./EntityFilePreview";
import { type Attachment } from "./entityFiles";
import { modelRequest } from "./modelEntityApi";

function SavedPreview({ files, attachment }: { files: Map<string, Blob>; attachment: Attachment }) {
  const load = useCallback(async () => {
    const file = files.get(attachment._id);
    if (!file) throw new Error("File is unavailable. Reload asset files.");
    return file;
  }, [files, attachment._id]);
  return <EntityFilePreview key={attachment._id} name={attachment.filename} size={attachment.size} media={attachment.media_type} load={load} />;
}
export default function EntityAttachments({ assetId, name, folders, revision, attachments, canDownload, canEdit, onRemoved, onAddFiles, onPathsChanged }: {
  onPathsChanged: (changes: { attachment_id: string; path: string }[], revision: number, folders?: string[]) => void;
  assetId: string; name: string; folders: string[]; onAddFiles: (directory: string) => void; revision: number; attachments: Attachment[]; canDownload: boolean; canEdit: boolean; onRemoved: () => void;
}) {
  const [selected, setSelected] = useState(attachments[0]?._id);
  const [removing, setRemoving] = useState<{ files: Attachment[]; folders: string[]; revision: number; onDeleted?: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [identity] = useState(platformIdentity);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = () => mounted.current && identity === platformIdentity();
  const attachment = attachments.find(file => file._id === selected) ?? attachments[0];
  const maxBytes = usePlatformStore(state => state.fileLimits.max_asset_bytes);
  const [bundle, setBundle] = useState<{ key: string; files?: Map<string, Blob>; error?: string } | null>(null);
  const [retry, setRetry] = useState(0);
  // Attachment IDs identify immutable bytes; moving paths must retain the cache.
  const contentsKey = attachments.map(file => `${file._id}:${file.size}`).sort().join(",");
  const bundleKey = `${assetId}:${contentsKey}:${retry}`;
  const requestFiles = useEffectEvent((signal: AbortSignal) => loadAssetFiles(assetId, revision, attachments, maxBytes, signal));
  const downloads = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    if (!canDownload) return;
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 120000);
    let files: Map<string, Blob> | undefined, disposed = false;
    void requestFiles(controller.signal).then(loaded => {
      if (controller.signal.aborted) { loaded.clear(); throw new Error("Asset file loading timed out. Retry loading files."); }
      files = loaded;
      setBundle({ key: bundleKey, files });
    }).catch(caught => {
      if (!disposed) setBundle({ key: bundleKey, error: controller.signal.aborted ? "Asset file loading timed out. Retry loading files." : caught instanceof Error ? caught.message : "Could not load asset files." });
    }).finally(() => clearTimeout(timer));
    return () => { disposed = true; clearTimeout(timer); controller.abort(); files?.clear(); };
  }, [assetId, maxBytes, canDownload, bundleKey]);
  useEffect(() => {
    const urls = downloads.current;
    return () => { for (const [url, timer] of urls) { clearTimeout(timer); URL.revokeObjectURL(url); } urls.clear(); };
  }, []);
  const cached = bundle?.key === bundleKey && (!bundle.files || bundle.files.size === attachments.length) ? bundle : null;
  function saveBlob(file: Blob, filename: string) {
    if (!current()) return;
    const url = URL.createObjectURL(file), link = document.createElement("a");
    link.href = url; link.download = filename; link.click();
    downloads.current.set(url, setTimeout(() => { URL.revokeObjectURL(url); downloads.current.delete(url); }, 60000));
  }
  async function downloadFiles(files: Attachment[], folders: string[] = []) {
    if (!canDownload || downloadBusy || !cached?.files || (!files.length && !folders.length)) return;
    setDownloadError(null);
    if (files.length === 1 && !folders.length) {
      const blob = cached.files.get(files[0]._id);
      if (blob) saveBlob(blob, files[0].path.split("/").at(-1)!);
      return;
    }
    setDownloadBusy(true);
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      for (const folder of folders) zip.folder(folder);
      for (const file of files) {
        const blob = cached.files.get(file._id);
        if (!blob) throw new Error("A selected file is unavailable. Reload files.");
        zip.file(file.path, blob);
      }
      const archive = await zip.generateAsync({ type: "blob", compression: "STORE", streamFiles: true });
      saveBlob(archive, `${name.replace(/[\\/:]/g, "_")}.zip`);
    } catch (caught) { if (current()) setDownloadError(caught instanceof Error ? caught.message : "Could not download selected files."); }
    finally { if (current()) setDownloadBusy(false); }
  }
  function requestRemove(files: Attachment[], folders: string[] = [], onDeleted?: () => void) { if (canEdit && !busy && (files.length || folders.length)) { setRemoving({ files, folders, revision, onDeleted }); setRemoveError(null); } }
  async function remove() {
    if (!removing || busy) return;
    setBusy(true); setRemoveError(null);
    try {
      const files = removing.files;
      if (files.length === 1 && !removing.folders.length) {
        const result = await modelRequest(`/model-entities/${assetId}/attachments/${files[0]._id}`, "DELETE", { expected_revision: removing.revision }) as { removed?: boolean; asset_id?: string; attachment_id?: string; revision?: number };
        if (result.removed !== true || result.asset_id !== assetId || result.attachment_id !== files[0]._id || result.revision !== removing.revision + 1) throw new Error("Removal result is unconfirmed. Reload files before continuing.");
      } else {
        const ids = files.map(file => file._id);
        const result = await modelRequest(`/model-entities/${assetId}/attachments/batch`, "POST", { action: "delete", ids, ...(removing.folders.length ? { folders: removing.folders } : {}), expected_revision: removing.revision }) as { removed: boolean; asset_id: string; attachment_ids: string[]; revision: number; folders?: string[] };
        if (!result.removed || result.asset_id !== assetId || result.revision !== removing.revision + 1 || !Array.isArray(result.attachment_ids) || result.attachment_ids.length !== ids.length || result.attachment_ids.some(id => !ids.includes(id))) throw new Error("Deletion result is unconfirmed. Reload files before continuing.");
        if (!files.length && result.folders && current()) { removing.onDeleted?.(); setRemoving(null); onPathsChanged([], result.revision, result.folders); return; }
      }
      if (!current()) return;
      removing.onDeleted?.(); setRemoving(null); onRemoved();
    } catch (caught) { if (current()) setRemoveError(caught instanceof Error ? caught.message : "Could not remove file."); }
    finally { if (current()) setBusy(false); }
  }
  return <section className="entity-files" aria-label="Attached files">
    <EntityFileSplit list={<EntityFileTree assetId={assetId} revision={revision} name={name} folders={folders} files={attachments} selected={attachment?._id} canEdit={canEdit} onSelect={setSelected} onChanged={onRemoved} onAddFiles={onAddFiles} onPathsChanged={onPathsChanged} onDeleteFiles={requestRemove} onDownloadFiles={(files, folders) => void downloadFiles(files, folders)} canDownload={canDownload} downloadReady={Boolean(cached?.files) && !downloadBusy} externalBusy={downloadBusy || busy} />} preview={attachment ? <div className="entity-files__preview entity-files__viewer">
      <header className="entity-files__header">
        <div className="entity-files__identity"><Text fw={600} truncate title={attachment.path}>{attachment.path.split("/").at(-1)}</Text><Text size="sm" c="dimmed">{attachment.path !== attachment.filename && `${attachment.path} · `}{Math.ceil(attachment.size / 1024)} KB</Text></div>
        <Group gap={8} wrap="nowrap" className="entity-files__actions">
          {canDownload && <Tooltip label="Download file" withArrow><button type="button" className="entity-icon-button" aria-label="Download file" disabled={!cached?.files || downloadBusy} onClick={() => void downloadFiles([attachment])}><IconDownload size={18} /></button></Tooltip>}

        </Group>
      </header>
      {downloadError && <Alert color="red">{downloadError}</Alert>}
      {canDownload ? cached?.files ? <SavedPreview files={cached.files} attachment={attachment} /> : cached?.error ? <Alert color="red" title="Could not load asset files">{cached.error}<Button mt="sm" variant="subtle" className="ui-button-template ui-button-template--surface" onClick={() => setRetry(value => value + 1)}>Retry loading files</Button></Alert> : <div className="entity-files__content" aria-busy="true" /> : <Alert>File download permission is required to preview original attachments.</Alert>}
    </div> : <div className="model-entities__empty"><Text c="dimmed">Select a file to preview, or add files to this asset.</Text></div>} />
    {removing && <ActionConfirmModal opened title={removing.folders.length ? "Delete items" : removing.files.length > 1 ? "Delete files" : "Remove file"} description={removing.folders.length ? `Delete the selected folders and files, including their contents?` : removing.files.length > 1 ? `Delete ${removing.files.length} selected files? Other files will be kept.` : `Remove ${removing.files[0].path.split("/").at(-1)} from this asset? Other files will be kept.`} confirmLabel={removing.folders.length ? "Delete items" : removing.files.length > 1 ? "Delete files" : "Remove file"} cancelLabel={removeError ? "Close and reload files" : "Cancel"} onClose={() => { if (!busy) { setRemoving(null); if (removeError) onRemoved(); } }} onConfirm={() => void remove()} isLoading={busy} error={removeError} />}
  </section>;
}
