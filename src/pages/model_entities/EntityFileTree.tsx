import { useEffect, useRef, useState, type MouseEvent, type KeyboardEvent, type DragEvent } from "react";
import { Alert, Button, Group, Menu, Portal, Select, Stack, Text, TextInput, Title, Tooltip } from "@mantine/core";
import { IconChevronDown, IconChevronRight, IconDots, IconFile, IconFolder, IconFolderPlus, IconTrash, IconUpload, IconArrowRight, IconEdit, IconDownload, IconCheck, IconFold, IconSquareOff } from "@tabler/icons-react";
import AppModal from "../../components/appModal/AppModal";
import ActionConfirmModal from "../../components/actionConfirmModal/ActionConfirmModal";
import { platformIdentity } from "../../store/platform_store";
import { modelRequest } from "./modelEntityApi";
import type { Attachment } from "./entityFiles";

const FILE_DRAG_TYPE = "application/x-model-entity-file";
type Change = { attachment_id: string; path: string };
const folderKey = (path: string) => `folder:${path.toLowerCase()}`;
const under = (path: string, folder: string) => path.toLowerCase() === folder.toLowerCase() || path.toLowerCase().startsWith(folder.toLowerCase() + "/");
type Folder = { path: string; name: string; folders: Folder[]; files: Attachment[] };
function fileTree(folders: string[], files: Attachment[]) {
  const root: Folder = { path: "", name: "", folders: [], files: [] }, nodes = new Map([["", root]]);
  function directory(path: string): Folder {
    const key = path.toLowerCase(), known = nodes.get(key);
    if (known) return known;
    const parts = path.split("/"), name = parts.pop()!, parent = directory(parts.join("/"));
    const node = { path, name, folders: [], files: [] };parent.folders.push(node);nodes.set(key, node);return node;
  }
  folders.forEach(directory);
  files.forEach(file => directory(file.path.split("/").slice(0, -1).join("/")).files.push(file));
  return { root, paths: [...nodes.values()].filter(node => node.path).map(node => node.path).sort((a, b) => a.localeCompare(b)) };
}
const orderedFolders = (folder: Folder) => [...folder.folders].sort((a, b) => a.name.localeCompare(b.name));
const orderedFiles = (folder: Folder) => [...folder.files].sort((a, b) => a.path.localeCompare(b.path));
type MenuTarget = { x: number; y: number; folder: Folder; file?: Attachment };
type Edit = { mode: "create" | "move" | "remove" | "renameFile" | "renameFolder" | "moveMany"; path: string; file?: Attachment; files?: Attachment[]; folders?: string[]; revision: number };
export default function EntityFileTree({ assetId, revision, name, folders, files, selected, canEdit, canDownload, downloadReady, externalBusy, onSelect, onChanged, onAddFiles, onPathsChanged, onDeleteFiles, onDownloadFiles }: {
  assetId: string; revision: number; name: string; folders: string[]; files: Attachment[]; selected?: string; canEdit: boolean; canDownload: boolean; downloadReady: boolean; externalBusy: boolean;
  onDeleteFiles: (files: Attachment[], folders?: string[], onDeleted?: () => void) => void; onDownloadFiles: (files: Attachment[], folders?: string[]) => void;
  onPathsChanged: (changes: Change[], revision: number, folders?: string[]) => void;
  onSelect: (id: string) => void; onChanged: () => void; onAddFiles: (directory: string) => void;
}) {
  const { root: tree, paths } = fileTree(folders, files);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set(selected ? [selected] : []));
  const [anchor, setAnchor] = useState(selected);
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const [editing, setEditing] = useState<Edit | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [identity] = useState(platformIdentity);
  const [draggingIds, setDraggingIds] = useState<string[]>([]);
  const [dropFolder, setDropFolder] = useState<string | null>(null);
  const dragged = useRef<{ id: string; ids: string[]; folders: string[]; revision: number } | null>(null);
  const moving = useRef(false), mounted = useRef(true), opener = useRef<HTMLElement | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = () => mounted.current && identity === platformIdentity();
  const locked = busy || externalBusy;
  const pickedFolders = paths.filter(path => picked.has(folderKey(path)));
  const roots = (folders: string[]) => folders.filter(path => !folders.some(other => other.toLowerCase() !== path.toLowerCase() && under(path, other)));
  const pickedRoots = roots(pickedFolders);
  const pickedFiles = files.filter(file => picked.has(file._id) || pickedRoots.some(folder => under(file.path, folder)));
  const pickedCount = pickedFolders.length + files.filter(file => picked.has(file._id)).length;
  const menuKey = menu?.file?._id ?? (menu?.folder.path ? folderKey(menu.folder.path) : undefined);
  const usePicked = menuKey ? picked.has(menuKey) : Boolean(menu);
  const menuFolders = usePicked ? pickedRoots : menu?.folder.path && !menu.file ? [menu.folder.path] : [];
  const menuFiles = usePicked ? pickedFiles : menu?.file ? [menu.file] : files.filter(file => menuFolders.some(folder => under(file.path, folder)));
  const menuCount = menuFolders.length + menuFiles.filter(file => !menuFolders.some(folder => under(file.path, folder))).length;
  function visible(folder: Folder): string[] {
    return [...orderedFolders(folder).flatMap(child => [folderKey(child.path), ...(collapsed.has(child.path.toLowerCase()) ? [] : visible(child))]), ...orderedFiles(folder).map(file => file._id)];
  }
  const visibleRows = visible(tree);
  function selectRow(event: MouseEvent<HTMLElement>, key: string) {
    const additive = event.ctrlKey || event.metaKey;
    if (event.shiftKey && anchor && visibleRows.includes(anchor)) {
      const a = visibleRows.indexOf(anchor), b = visibleRows.indexOf(key);
      const range = visibleRows.slice(Math.min(a, b), Math.max(a, b) + 1);
      setPicked(previous => new Set(additive ? [...previous, ...range] : range));
    } else {
      setPicked(previous => { const next = new Set(additive ? previous : []); if (additive && next.has(key)) next.delete(key); else next.add(key); return next; });
      setAnchor(key);
    }
  }
  function startDrag(event: DragEvent<HTMLElement>, key: string, file?: Attachment, folder?: Folder) {
    if (!canEdit || locked || editing || !current()) { event.preventDefault(); return; }
    event.stopPropagation(); setMenu(null); setError(null);
    const folders = picked.has(key) ? pickedRoots : folder ? [folder.path] : [];
    const selection = picked.has(key) ? pickedFiles : file ? [file] : files.filter(file => folders.some(folder => under(file.path, folder)));
    if (!picked.has(key)) { setPicked(new Set([key])); setAnchor(key); }
    const ids = selection.map(file => file._id);
    dragged.current = { id: key, ids, folders, revision }; setDraggingIds([...ids, ...folders.map(folderKey)]);
    event.dataTransfer.setData(FILE_DRAG_TYPE, key); event.dataTransfer.effectAllowed = "move";
  }
  function changesFor(selection: Attachment[], folders: string[], destination: string): Change[] {
    return selection.map(file => {
      const folder = folders.find(folder => under(file.path, folder));
      const path = folder ? [destination, folder.split("/").at(-1)!].filter(Boolean).join("/") + file.path.slice(folder.length) : [destination, file.path.split("/").at(-1)!].filter(Boolean).join("/");
      return { attachment_id: file._id, path };
    });
  }
  function rekeyFolders(changes: { path: string; next_path: string }[]) {
    const rewrite = (key: string) => {
      const change = changes.find(change => key === folderKey(change.path) || key.startsWith(folderKey(change.path) + "/"));
      return change ? folderKey(change.next_path) + key.slice(folderKey(change.path).length) : key;
    };
    setPicked(previous => new Set([...previous].map(rewrite))); setAnchor(previous => previous ? rewrite(previous) : previous);
  }
  function openMenu(event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>, folder: Folder, file?: Attachment) {
    if (locked) return;
    event.preventDefault();event.stopPropagation();opener.current = event.currentTarget;
    const bounds = event.currentTarget.getBoundingClientRect();
    setMenu({ x: "clientX" in event ? event.clientX : bounds.left, y: "clientY" in event ? event.clientY : bounds.bottom, folder, file });
  }
  function context(folder: Folder, file?: Attachment) {
    return { onContextMenu: (event: MouseEvent<HTMLElement>) => openMenu(event, folder, file), onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openMenu(event, folder, file);
    } };
  }
  function edit(mode: Edit["mode"]) {
    if (!menu) return;
    if (mode === "move" && (menuFiles.length > 1 || menuFolders.length)) mode = "moveMany";
    const file = menu.file ?? menuFiles[0];
    setEditing({ mode, path: menu.folder.path, file, files: menuFiles, folders: menuFolders, revision });
    setValue(mode === "move" ? file!.path : mode === "renameFile" ? file!.path.split("/").at(-1)! : mode === "renameFolder" ? menu.folder.name : mode === "moveMany" ? menuFolders.length ? menuFolders[0].split("/").slice(0, -1).join("/") : menu.folder.path : "");
    setError(null);setMenu(null);
  }
  function close() { if (!busy) { setEditing(null);if (error) onChanged(); } }
  function endDrag() { dragged.current = null;setDraggingIds([]);setDropFolder(null); }
  function accepts(event: DragEvent<HTMLElement>) { return canEdit && !locked && !moving.current && !editing && current() && dragged.current && event.dataTransfer.types.includes(FILE_DRAG_TYPE); }
  function dragOver(event: DragEvent<HTMLElement>) {
    if (!accepts(event)) return;
    event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect = "move";setDropFolder(event.currentTarget.dataset.entityFolder ?? "");
  }
  function dragLeave(event: DragEvent<HTMLElement>) {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    const path = event.currentTarget.dataset.entityFolder ?? "";setDropFolder(previous => previous === path ? null : previous);
  }
  function drop(event: DragEvent<HTMLElement>) {
    if (!accepts(event)) return;
    event.preventDefault();event.stopPropagation();
    const source = dragged.current!, directory = event.currentTarget.dataset.entityFolder ?? "";
    const selection = files.filter(file => source.ids.includes(file._id));endDrag();
    if (selection.length !== source.ids.length || event.dataTransfer.getData(FILE_DRAG_TYPE) !== source.id) return;
    const changes = changesFor(selection, source.folders, directory);
    if (changes.every(change => files.find(file => file._id === change.attachment_id)!.path.toLowerCase() === change.path.toLowerCase()) && source.folders.every(folder => folder.toLowerCase() === [directory, folder.split("/").at(-1)].filter(Boolean).join("/").toLowerCase())) return;
    void moveFiles(selection, changes, source.revision, directory, source.folders);
  }
  function reveal(changes: Change[]) {
    setCollapsed(previous => { const next = new Set(previous);for (const change of changes) { const parts = change.path.split("/");for (let end = 1; end < parts.length; end++) next.delete(parts.slice(0, end).join("/").toLowerCase()); }return next; });
  }
  async function moveFiles(selection: Attachment[], changes: Change[], expected: number, destination = "", sourceFolders: string[] = []) {
    if (!canEdit || locked || moving.current || !current()) return false;
    moving.current = true;setBusy(true);setError(null);
    try {
      let confirmed: Change[], nextFolders: string[] | undefined, folderChanges: { path: string; next_path: string }[] = [];
      if (selection.length === 1 && !sourceFolders.length) {
        const result = await modelRequest(`/model-entities/${assetId}/attachments/${selection[0]._id}`, "PATCH", { path: changes[0].path, expected_revision: expected }) as { asset_id: string; attachment_id: string; path: string; revision: number };
        if (result.asset_id !== assetId || result.attachment_id !== selection[0]._id || result.path !== changes[0].path || result.revision !== expected + 1) throw new Error("Move result is unconfirmed. Reload files.");
        confirmed = [result];
      } else {
        const result = await modelRequest(`/model-entities/${assetId}/attachments/batch`, "POST", { action: "move", ids: selection.map(file => file._id), ...(sourceFolders.length ? { folders: sourceFolders } : {}), destination, expected_revision: expected }) as { asset_id: string; revision: number; changes: Change[]; folders?: string[]; folder_changes?: { path: string; next_path: string }[] };
        if (result.asset_id !== assetId || result.revision !== expected + 1 || !Array.isArray(result.changes) || result.changes.length !== changes.length || result.changes.some(change => !changes.some(expected => expected.attachment_id === change.attachment_id && expected.path === change.path))) throw new Error("Move result is unconfirmed. Reload files.");
        if (sourceFolders.length && (!Array.isArray(result.folders) || !Array.isArray(result.folder_changes) || result.folder_changes.length !== sourceFolders.length)) throw new Error("Folder move is unconfirmed. Reload files.");
        confirmed = result.changes; nextFolders = result.folders; folderChanges = result.folder_changes ?? [];
      }
      if (!current()) return false;
      reveal(confirmed);rekeyFolders(folderChanges);onPathsChanged(confirmed, expected + 1, nextFolders);return true;
    } catch (caught) { if (current()) setError(caught instanceof Error ? caught.message : "Could not move files.");return false; }
    finally { moving.current = false;if (current()) setBusy(false); }
  }
  async function save() {
    if (!editing || locked) return;
    if ((editing.mode === "renameFile" || editing.mode === "renameFolder") && (!value.trim() || /[\\/]/.test(value) || value === "." || value === "..")) { setError("Use a name without path separators.");return; }
    const path = (editing.mode === "create" ? [editing.path, value].filter(Boolean).join("/") : editing.mode === "renameFile" ? [...editing.file!.path.split("/").slice(0, -1), value].join("/") : editing.mode === "renameFolder" ? [...editing.path.split("/").slice(0, -1), value].join("/") : editing.mode === "remove" ? editing.path : value).normalize("NFC");
    if (editing.mode === "move" || editing.mode === "renameFile") {
      if (path === editing.file!.path || await moveFiles([editing.file!], [{ attachment_id: editing.file!._id, path }], editing.revision)) setEditing(null);
      return;
    }
    if (editing.mode === "moveMany") {
      const selection = editing.files!;
      const sourceFolders = editing.folders ?? [], changes = changesFor(selection, sourceFolders, path);
      if ((changes.every(change => selection.find(file => file._id === change.attachment_id)!.path === change.path) && sourceFolders.every(folder => folder === [path, folder.split("/").at(-1)].filter(Boolean).join("/"))) || await moveFiles(selection, changes, editing.revision, path, sourceFolders)) setEditing(null);
      return;
    }
    if (editing.mode === "renameFolder" && path === editing.path) { setEditing(null);return; }
    setBusy(true);setError(null);
    try {
      if (editing.mode === "renameFolder") {
        const result = await modelRequest(`/model-entities/${assetId}/folders`, "PATCH", { path: editing.path, next_path: path, expected_revision: editing.revision }) as { asset_id: string; next_path: string; revision: number; changes: Change[]; folders: string[] };
        if (result.asset_id !== assetId || result.next_path !== path || result.revision !== editing.revision + 1 || !Array.isArray(result.changes) || !Array.isArray(result.folders)) throw new Error("Edit result is unconfirmed. Reload files.");
        if (!current()) return;
        setEditing(null);reveal(result.changes);rekeyFolders([{ path: editing.path, next_path: path }]);onPathsChanged(result.changes, result.revision, result.folders);
      } else {
        const result = await modelRequest(`/model-entities/${assetId}/folders`, editing.mode === "create" ? "POST" : "DELETE", { path, expected_revision: editing.revision }) as { asset_id: string; path: string; revision: number };
        if (result.asset_id !== assetId || result.path !== path || result.revision !== editing.revision + 1) throw new Error("Result is unconfirmed. Close and reload files.");
        if (current()) { setEditing(null);onChanged(); }
      }
    } catch (caught) { if (current()) setError(caught instanceof Error ? caught.message : "Could not update files."); }
    finally { if (current()) setBusy(false); }
  }
  function render(folder: Folder) {
    return <>
      {orderedFolders(folder).map(child => {
        const closed = collapsed.has(child.path.toLowerCase());
        return <div key={child.path} className="entity-file-tree__folder" data-entity-folder={child.path} data-drop-target={dropFolder === child.path || undefined} onDragOver={dragOver} onDragLeave={dragLeave} onDrop={drop}>
          <button type="button" className="entity-files__item entity-file-tree__entry" aria-label={`Folder ${child.path}`} aria-expanded={!closed} aria-pressed={picked.has(folderKey(child.path))} title={child.path} draggable={canEdit && !locked} data-dragging={draggingIds.includes(folderKey(child.path)) || undefined}
            onDragStart={event => startDrag(event, folderKey(child.path), undefined, child)} onDragEnd={endDrag}
            onMouseDown={event => { if (event.shiftKey) event.preventDefault(); }}
            onClick={event => {
              selectRow(event, folderKey(child.path));
              if (event.shiftKey || event.ctrlKey || event.metaKey) return;
              setCollapsed(previous => { const next = new Set(previous), key = child.path.toLowerCase(); if (next.has(key)) next.delete(key); else next.add(key); return next; });
            }} {...context(child)}>
            {closed ? <IconChevronRight size={14} /> : <IconChevronDown size={14} />}<IconFolder size={18} /><span>{child.name}</span>
          </button>
          {!closed && <div className="entity-file-tree__children" role="group" aria-label={child.path}>{render(child)}</div>}
        </div>;
      })}
      {orderedFiles(folder).map(file => <button key={file._id} type="button" className="entity-files__item entity-file-tree__entry" aria-label={file.path} aria-pressed={picked.has(file._id)} aria-current={selected === file._id ? "true" : undefined} title={file.path} draggable={canEdit && !locked} data-dragging={draggingIds.includes(file._id) || undefined}
        onMouseDown={event => { if (event.shiftKey) event.preventDefault(); }} onClick={event => { selectRow(event, file._id); onSelect(file._id); }}
        onDragStart={event => startDrag(event, file._id, file)} onDragEnd={endDrag} {...context(folder, file)}><IconFile size={18} /><span>{file.path.split("/").at(-1)}</span></button>)}
    </>;
  }
  const editTitle = editing?.mode === "create" ? "Create folder" : editing?.mode === "renameFile" ? "Edit file" : editing?.mode === "renameFolder" ? "Edit folder" : editing?.mode === "moveMany" ? editing.folders?.length ? "Move selected items" : "Move selected files" : "Move file";
  return <div className="entity-file-tree" {...context(tree)}>
    <header className="entity-file-tree__header"><Title order={2} className="model-entities__detail-title">{name}</Title><Tooltip label="File actions" withArrow><button type="button" className="entity-icon-button" aria-label="File actions" disabled={locked} onClick={event => { const bounds = event.currentTarget.getBoundingClientRect();opener.current = event.currentTarget;setMenu({ x: bounds.left, y: bounds.bottom, folder: tree }); }}><IconDots size={18} /></button></Tooltip></header>
    {(pickedCount > 1 || pickedFolders.length > 0) && <Text size="xs" className="entity-file-tree__selection" role="status">{pickedCount} {pickedFolders.length ? pickedCount === 1 ? "item" : "items" : "files"} selected</Text>}
    {error && !editing && <Alert color="red" role="alert">{error}<Button mt="xs" variant="subtle" className="ui-button-template ui-button-template--surface" onClick={() => { setError(null);onChanged(); }}>Reload files</Button></Alert>}
    <div className="entity-file-tree__body" aria-label="Asset folders and files" data-entity-folder="" data-drop-target={dropFolder === "" || undefined} onDragOver={dragOver} onDragLeave={dragLeave} onDrop={drop} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") { event.preventDefault();setPicked(new Set(visibleRows)); } }}>{render(tree)}{!files.length && !folders.length && <Text size="sm" c="dimmed">No files attached yet. Drop files here to add them.</Text>}</div>
    <Menu opened={Boolean(menu)} onChange={opened => { if (!opened) { setMenu(null);opener.current?.focus(); } }} withinPortal width={240} position="bottom-start" offset={0} floatingStrategy="fixed" returnFocus={false} trapFocus zIndex={400} classNames={{ dropdown: "schematic-context-menu library__context-menu", item: "schematic-context-menu__item" }}>
      <Portal><Menu.Target><span aria-hidden style={{ position: "fixed", left: menu?.x ?? 0, top: menu?.y ?? 0, width: 0, height: 0, pointerEvents: "none" }} /></Menu.Target></Portal>
      <Menu.Dropdown>
        {menuCount > 1 && <Menu.Label>{menuFolders.length ? "Selected items" : `${menuFiles.length} files selected`}</Menu.Label>}
        {menuKey && <Menu.Item leftSection={<IconCheck size={16} />} onClick={() => { setPicked(previous => { const next = new Set(previous); if (next.has(menuKey)) next.delete(menuKey); else next.add(menuKey); return next; }); setAnchor(menuKey); }}>{picked.has(menuKey) ? "Deselect" : "Select"}</Menu.Item>}
        <Menu.Item leftSection={<IconCheck size={16} />} disabled={!visibleRows.length} onClick={() => setPicked(new Set(visibleRows))}>Select all</Menu.Item>
        {pickedCount > 0 && <Menu.Item leftSection={<IconSquareOff size={16} />} onClick={() => { setPicked(new Set()); setAnchor(undefined); }}>Clear selection</Menu.Item>}
        <Menu.Item leftSection={<IconFold size={16} />} disabled={!paths.length} onClick={() => setCollapsed(new Set(paths.map(path => path.toLowerCase())))}>Collapse all</Menu.Item>
        {canEdit && <Menu.Item leftSection={<IconFolderPlus size={16} />} onClick={() => edit("create")}>{menu?.folder.path ? "New subfolder" : "New folder"}</Menu.Item>}
        {canEdit && <Menu.Item leftSection={<IconUpload size={16} />} onClick={() => { if (menu) onAddFiles(menu.folder.path);setMenu(null); }}>Add files here</Menu.Item>}
        {canEdit && menu?.file && menuFiles.length === 1 && !menuFolders.length && <Menu.Item leftSection={<IconEdit size={16} />} onClick={() => edit("renameFile")}>Edit file</Menu.Item>}
        {canEdit && menu?.folder.path && !menu.file && menuCount === 1 && <Menu.Item leftSection={<IconEdit size={16} />} onClick={() => edit("renameFolder")}>Edit folder</Menu.Item>}
        {canEdit && menuCount > 0 && <Menu.Item leftSection={<IconArrowRight size={16} />} onClick={() => edit(menuFolders.length || menuFiles.length > 1 ? "moveMany" : "move")}>{menuFolders.length ? menuCount > 1 ? "Move selected items" : "Move folder" : menuFiles.length > 1 ? "Move selected files" : "Move file"}</Menu.Item>}
        {canDownload && menuCount > 0 && <Menu.Item leftSection={<IconDownload size={16} />} disabled={!downloadReady} onClick={() => { onDownloadFiles(menuFiles, paths.filter(path => menuFolders.some(folder => under(path, folder))));setMenu(null); }}>{menuFolders.length ? menuCount > 1 ? "Download selected items" : "Download folder" : menuFiles.length > 1 ? "Download selected files" : "Download file"}</Menu.Item>}
        {canEdit && (menuFiles.length > 0 || menuCount > 1) && <Menu.Item leftSection={<IconTrash size={16} />} onClick={() => { onDeleteFiles(menuFiles, menuFolders, () => { setPicked(new Set()); setAnchor(undefined); });setMenu(null); }}>{menuFolders.length ? menuCount > 1 ? "Delete selected items" : "Delete folder" : menuFiles.length > 1 ? "Delete selected files" : "Delete file"}</Menu.Item>}
        {canEdit && menu?.folder.path && !menu.file && menuCount === 1 && <Menu.Item leftSection={<IconTrash size={16} />} disabled={menu.folder.files.length > 0 || menu.folder.folders.length > 0} onClick={() => edit("remove")}>Remove folder</Menu.Item>}
      </Menu.Dropdown>
    </Menu>
    {editing && editing.mode !== "remove" && <AppModal opened title={editTitle} busy={busy} onClose={close}><form onSubmit={event => { event.preventDefault();void save(); }}><Stack>
      {error && <Alert color="red" role="alert">{error}</Alert>}
      {editing.mode === "create" && editing.path && <Text size="sm" c="dimmed">Inside {editing.path}</Text>}
      {editing.mode === "moveMany" ? <Select label="Destination folder" data={[{ value: "", label: "Asset root" }, ...paths.map(path => ({ value: path, label: path }))]} value={value} allowDeselect={false} disabled={busy} onChange={value => setValue(value ?? "")} classNames={{ label: "app-modal__field-label", input: "app-modal__field-input" }} /> : <TextInput data-autofocus required label={editing.mode === "create" || editing.mode === "renameFolder" ? "Folder name" : editing.mode === "renameFile" ? "File name" : "File path"} value={value} maxLength={500} disabled={busy} onChange={event => setValue(event.currentTarget.value)} classNames={{ label: "app-modal__field-label", input: "app-modal__field-input" }} />}
      <Group justify="flex-end"><Button variant="subtle" className="ui-button-template ui-button-template--surface" onClick={close} disabled={busy}>{error ? "Close and reload files" : "Cancel"}</Button><Button type="submit" className="ui-button-template ui-button-template--accent" loading={busy} disabled={editing.mode !== "moveMany" && !value.trim()}>{editing.mode === "create" ? "Create folder" : editing.mode === "renameFile" || editing.mode === "renameFolder" ? "Save changes" : editing.mode === "move" ? "Move file" : "Move files"}</Button></Group>
    </Stack></form></AppModal>}
    {editing?.mode === "remove" && <ActionConfirmModal opened title="Remove folder" description={`Remove empty folder ${editing.path}?`} confirmLabel="Remove folder" cancelLabel={error ? "Close and reload files" : "Cancel"} onClose={close} onConfirm={() => void save()} isLoading={busy} error={error} />}
  </div>;
}
