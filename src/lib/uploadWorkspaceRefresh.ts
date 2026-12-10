import { useSchematicsStore, type Schematic } from '../store/schematic_store';
import { useCollectionsStore } from '../store/collections_store';
import { useLibraryStore } from '../store/library_store';
import { useUserStore } from '../store/user_store';
import { useSchematicPersonalStore } from '../store/schematic_personal_store';
let dirty = 0;
let refreshed = 0;
let refreshing = false;
let dragging = false;
let copying = 0;
let initialized = false;
let epoch = '';
function refreshScope() { const user = useUserStore.getState(); return JSON.stringify([user.sessionEpoch, user.activeUser?._id, user.activeUser?.parent_user_id, useLibraryStore.getState().studioId]); }
let nextRefresh = 0;
let personalDirty = false;
const deletedIds = new Set<string>();
const edited = new Map<string, Pick<Schematic, "name" | "description" | "tags" | "tag_ids">>();
export function beginUploadAwareCopy() { copying++; return () => { copying = Math.max(0, copying - 1); }; }
export function markReviewMutationDirty(deletedId?: string, asset?: Schematic) {
  personalDirty = true;
  if (deletedId) { deletedIds.add(deletedId); edited.delete(deletedId); }
  if (asset) edited.set(asset._id, { name: asset.name, description: asset.description, tags: asset.tags, tag_ids: asset.tag_ids });
  markUploadsDirty();
}
export function markUploadsDirty() { dirty++; epoch = refreshScope(); }
function safe() {
  if (dragging || copying) return false;
  if (document.querySelector('[role="dialog"], [role="menu"], .schematic-selection')) return false;
  return !(document.activeElement instanceof HTMLElement && document.activeElement.matches('input, textarea, [contenteditable="true"]'));
}
export async function refreshUploadsIfSafe() {
  if (!initialized) {
    window.addEventListener('upload-operations-invalidated', () => { refreshed = dirty; edited.clear(); deletedIds.clear(); personalDirty = false; nextRefresh = 0; });
    window.addEventListener('dragstart', () => { dragging = true; });
    const end = () => { dragging = false; };
    window.addEventListener('drop', end); window.addEventListener('dragend', end); window.addEventListener('blur', end);
    initialized = true;
  }
  if (refreshing || Date.now() < nextRefresh || dirty === refreshed || !safe() || (useSchematicsStore.getState().active && useSchematicsStore.getState().isLoading) || useCollectionsStore.getState().isDetailLoading || useLibraryStore.getState().isLoading) return;
  if (epoch !== refreshScope()) { refreshed = dirty; deletedIds.clear(); edited.clear(); personalDirty = false; return; }
  refreshing = true;
  const target = dirty;
  const expectedEpoch = epoch;
  const path = window.location.pathname;
  const canInstall = () => safe() && expectedEpoch === refreshScope() && path === window.location.pathname;
  try {
    const rootBefore = useSchematicsStore.getState();
    for (const [id, fields] of edited) rootBefore.updateSchematicLocal(id, fields);
    for (const id of deletedIds) if (rootBefore.schematics.some(row => row._id === id)) rootBefore.removeSchematicLocal(id);
    useCollectionsStore.setState(state => {
      const active = state.activeCollection;
      if (!active) return {};
      const removed = active.schematics.filter(row => deletedIds.has(row._id)).length;
      return { activeCollection: { ...active, schematics: active.schematics.filter(row => !deletedIds.has(row._id)).map(row => ({ ...row, ...edited.get(row._id) })),
        schematicCount: Math.max(0, active.schematicCount - removed) }, activeCollectionTotalCount: Math.max(0, state.activeCollectionTotalCount - removed) };
    });
    edited.clear();
    if (deletedIds.size) { useSchematicPersonalStore.getState().forget([...deletedIds]); deletedIds.clear(); }
    const root = useSchematicsStore.getState();
    const collections = useCollectionsStore.getState();
    // Personal ranked views are unaffected by new, never-retrieved/nonfavorite assets.
    const reads: Promise<unknown>[] = [useLibraryStore.getState().fetchTree({ background: true, canInstall })];
    if (root.active && (root.view === 'library' || personalDirty)) reads.push(root.fetchSchematics(undefined, false, { background: true, canInstall }));
    if (collections.activeCollection) reads.push(collections.fetchCollection(collections.activeCollection._id, { background: true, canInstall }));
    const results = await Promise.all(reads);
    if (canInstall() && results.every(Boolean)) { refreshed = target; if (dirty === target) personalDirty = false; }
    else nextRefresh = Date.now() + 5000;
  } catch { nextRefresh = Date.now() + 5000; }
  finally { refreshing = false; }
}
