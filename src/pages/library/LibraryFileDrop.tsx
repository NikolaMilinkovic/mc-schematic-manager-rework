import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import CreateSchematicModal from "../collections/components/collection_details/CreateSchematicModal";
import type { Collection } from "../upload_schematics/components/collectionsPicker/CollectionsPicker";
import { popupMessage } from "../../lib/popupMessage";
import { refreshSchematicWorkspace } from "../../lib/schematicBulkActions";
import { enqueueUploadBatch } from "../../store/upload_queue_store";
import { SCHEMATIC_DRAG_TYPE } from "./schematicDragContext";

type UploadDraft = { files: File[]; collection?: Collection; projectId?: string | null };

export default function LibraryFileDrop({ collection, projectId, flat = false }: { collection?: Collection; projectId?: string | null; flat?: boolean }) {
  const location = useLocation();
  const [dragLocation, setDragLocation] = useState<string | null>(null);
  const [draft, setDraft] = useState<UploadDraft | null>(null);
  const collectionId = collection?.collection_id;
  const collectionName = collection?.collection_name;

  useEffect(() => {
    const isFileDrag = (event: DragEvent) => Boolean(
      event.dataTransfer?.types.includes("Files") &&
      !event.dataTransfer.types.includes(SCHEMATIC_DRAG_TYPE),
    );
    const blocked = () => Boolean(document.querySelector('[role="dialog"]'));
    const clear = () => setDragLocation(null);
    const enter = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      if (!blocked()) setDragLocation(location.key);
    };
    const over = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      // Prevent the browser from navigating to dropped files, including over dialogs.
      event.preventDefault();
      if (!blocked()) {
        event.dataTransfer!.dropEffect = "copy";
        setDragLocation(location.key);
      }
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) clear();
    };
    const drop = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      clear();
      // Existing upload/editor drop handlers keep ownership of their dialog.
      if (blocked()) return;
      event.stopPropagation();
      const files = event.dataTransfer!.files;
      const directory = [...event.dataTransfer!.items].some(item => item.webkitGetAsEntry?.()?.isDirectory);
      if (directory || !files.length) {
        popupMessage("Drop schematic files. Folder uploads are not supported.", "error");
        return;
      }
      const file = files[0];
      if (files.length === 1 && !/\.(schem|schematic)$/i.test(file.name)) {
        popupMessage("Please drop a .schem or .schematic file.", "error");
        return;
      }
      if (files.length > 1) {
        enqueueUploadBatch([...files], collectionId && collectionName ? [{ collection_id: collectionId, collection_name: collectionName }] : [], projectId);
        return;
      }
      setDraft({
        files: [...files],
        projectId,
        collection: collectionId && collectionName
          ? { collection_id: collectionId, collection_name: collectionName }
          : undefined,
      });
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") clear(); };
    window.addEventListener("dragenter", enter, true);
    window.addEventListener("dragover", over, true);
    window.addEventListener("dragleave", leave, true);
    window.addEventListener("drop", drop, true);
    window.addEventListener("dragend", clear);
    window.addEventListener("blur", clear);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("dragenter", enter, true);
      window.removeEventListener("dragover", over, true);
      window.removeEventListener("dragleave", leave, true);
      window.removeEventListener("drop", drop, true);
      window.removeEventListener("dragend", clear);
      window.removeEventListener("blur", clear);
      window.removeEventListener("keydown", escape);
    };
  }, [location.key, collectionId, collectionName, projectId]);

  return <>
    {dragLocation === location.key && !draft && (
      <div className="library__file-drop" role="status">
        <strong>Drop schematic to upload</strong>
        <span>{collectionName ? `Collection: ${collectionName}` : "Review before saving"}</span>
        <span>.schem or .schematic · Multiple files supported</span>
      </div>
    )}
    {draft && <CreateSchematicModal
      projectId={draft.projectId}
      hideCollections={flat}
      opened
      initialFile={draft.files[0]}
      preselectedCollection={draft.collection}
      onClose={() => setDraft(null)}
      onSuccess={() => { void refreshSchematicWorkspace(); }}
    />}
  </>;
}
