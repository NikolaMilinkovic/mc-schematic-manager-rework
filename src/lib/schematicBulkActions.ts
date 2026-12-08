import customFetch from "./custom_fetch";
import { schematicMembershipWrites } from "./schematicMembershipWrites";
import { useSchematicsStore } from "../store/schematic_store";
import { useCollectionsStore } from "../store/collections_store";
import { libraryAccountKey, useLibraryStore } from "../store/library_store";
import type { SelectionDialog } from "../pages/browse_schematics/components/selectionState";
import { capturePersonalRead, personalReadScopeCurrent, personalSessionCurrent, useSchematicPersonalStore } from "../store/schematic_personal_store";

export type BulkResult = {
  outcome: "committed" | "rejected" | "unknown";
  succeededIds: string[];
  failed: { id: string; code: string }[];
  unknownIds: string[];
  warnings: { id?: string; code: string }[];
  message: string;
};

// Keep uncertain IDs blocked across route changes. A full reload/review starts
// a fresh session; navigating away must not silently enable a blind retry.
const uncertainIds = new Map<string, Set<string>>();

function previewSchematicMove(dialog: SelectionDialog, destinationId?: string): (committed: boolean) => void {
  if (dialog.action !== "move" || !dialog.sourceCollectionId || dialog.sourceCollectionId === destinationId)
    return () => {};
  const account = libraryAccountKey();
  const epoch = useLibraryStore.getState().accountEpoch;
  const root = useSchematicsStore.getState();
  const collection = useCollectionsStore.getState();
  const ids = new Set(dialog.ids);
  const source = collection.activeCollection;
  const detail = source?._id === dialog.sourceCollectionId ? {
    ...source, schematicCount: Math.max(0, source.schematicCount - ids.size),
    schematics: source.schematics.filter((item) => !ids.has(item._id)),
  } : null;
  const filteredRoot = root.active && root.selectedCollectionIds.length === 1 &&
    root.selectedCollectionIds[0] === dialog.sourceCollectionId
    ? root.schematics.filter((item) => !ids.has(item._id)) : null;
  const finish = schematicMembershipWrites.begin();
  if (root.isLoading) useSchematicsStore.setState({ isLoading: false });
  if (collection.isDetailLoading) useCollectionsStore.setState({ isDetailLoading: false });
  if (detail) useCollectionsStore.setState({
    activeCollection: detail,
    activeCollectionTotalCount: Math.max(0, collection.activeCollectionTotalCount - ids.size),
  });
  if (filteredRoot) useSchematicsStore.setState({
    schematics: filteredRoot, totalCount: Math.max(0, root.totalCount - ids.size),
  });
  return (committed: boolean) => {
    if (!committed && account === libraryAccountKey() && epoch === useLibraryStore.getState().accountEpoch) {
      const current = useCollectionsStore.getState();
      if (detail && current.activeCollection === detail &&
          current.activeCollectionPage === collection.activeCollectionPage &&
          current.activeCollectionSearchTerm === collection.activeCollectionSearchTerm)
        useCollectionsStore.setState({ activeCollection: source, activeCollectionTotalCount: collection.activeCollectionTotalCount });
      const currentRoot = useSchematicsStore.getState();
      if (filteredRoot && currentRoot.schematics === filteredRoot &&
          currentRoot.currentPage === root.currentPage && currentRoot.searchTerm === root.searchTerm &&
          currentRoot.selectedTags === root.selectedTags && currentRoot.selectedCollectionIds === root.selectedCollectionIds)
        useSchematicsStore.setState({ schematics: root.schematics, totalCount: root.totalCount });
    }
    finish();
  };
}

export async function runSchematicBulkAction(
  dialog: SelectionDialog,
  destinationId?: string,
): Promise<BulkResult> {
  const account = libraryAccountKey() ?? "anonymous";
  const read = capturePersonalRead();
  let path: string;
  let payload: object;
  if (dialog.action === "delete") {
    path = "/schematics/bulk-delete";
    payload = { schematicIds: dialog.ids };
  } else if (dialog.action === "move") {
    path = "/schematics/bulk-move";
    payload = {
      schematicIds: dialog.ids,
      sourceCollectionId: dialog.sourceCollectionId,
      destinationCollectionId: destinationId,
    };
  } else {
    path = `/add-schematics-to-collection/${dialog.action === "add" ? destinationId : dialog.sourceCollectionId}`;
    payload = {
      addedSchematicIds: dialog.action === "add" ? dialog.ids : [],
      removedSchematicIds: dialog.action === "remove" ? dialog.ids : [],
    };
  }
  const unknown = (): BulkResult => {
    const blocked = uncertainIds.get(account) ?? new Set<string>();
    for (const id of dialog.ids) blocked.add(id);
    uncertainIds.set(account, blocked);
    return {
      outcome: "unknown",
      succeededIds: [],
      failed: [],
      unknownIds: dialog.ids,
      warnings: [],
      message:
        "The result is uncertain. Reload and review before another action.",
    };
  };
  if (dialog.ids.some((id) => uncertainIds.get(account)?.has(id)))
    return unknown();
  if (dialog.action === "move" && schematicMembershipWrites.pending)
    return { outcome: "rejected", succeededIds: [], failed: dialog.ids.map(id => ({ id, code: "MOVE_PENDING" })), unknownIds: [], warnings: [], message: "A schematic move is already being saved. Try again when it finishes." };
  const finishMove = previewSchematicMove(dialog, destinationId);
  let committed = false;
  try {
    const response = await customFetch<Partial<BulkResult>>(
      path,
      "POST",
      JSON.stringify(payload),
      { "Content-Type": "application/json" },
    );
    const data = response.data;
    if (
      !data ||
      !["committed", "rejected", "unknown"].includes(String(data.outcome)) ||
      !Array.isArray(data.succeededIds) ||
      !Array.isArray(data.failed) ||
      !Array.isArray(data.unknownIds) ||
      typeof data.message !== "string"
    )
      return unknown();
    const result = data as BulkResult;
    if (result.outcome === "unknown") return unknown();
    const received = [
      ...result.succeededIds,
      ...result.failed.map((item) => item.id),
      ...result.unknownIds,
    ];
    if (
      received.length !== dialog.ids.length ||
      new Set(received).size !== received.length ||
      received.some((id) => !dialog.ids.includes(id))
    )
      return unknown();
    if (
      result.outcome === "committed" &&
      (response.status >= 400 ||
        result.succeededIds.length !== dialog.ids.length)
    )
      return unknown();
    if (
      result.outcome === "rejected" &&
      (result.succeededIds.length ||
        result.unknownIds.length ||
        result.failed.length !== dialog.ids.length)
    )
      return unknown();
    if (personalReadScopeCurrent(read)) {
      const unavailable = result.failed.filter((item) => item.code === "UNAVAILABLE").map((item) => item.id);
      useSchematicPersonalStore.getState().forget([...unavailable, ...(dialog.action === "delete" ? result.succeededIds : [])]);
    }
    committed = result.outcome === "committed";
    return {
      ...result,
      warnings: Array.isArray(result.warnings) ? result.warnings : [],
    };
  } catch {
    return unknown();
  } finally {
    finishMove(committed);
  }
}

const refreshes = new Map<string, Promise<boolean>>();
export function refreshSchematicWorkspace(
  account = libraryAccountKey(),
  reason: "write" | "edit" | "focus" = "write",
): Promise<boolean> {
  if (!account || libraryAccountKey() !== account) return Promise.resolve(false);
  const read = capturePersonalRead();
  // Distinct writes must supersede older query reads, even with identical filters.
  if (reason !== "focus") return refreshWorkspaceCycle(reason, read.session);
  const root = useSchematicsStore.getState(), collections = useCollectionsStore.getState();
  const key = JSON.stringify([read.scope, account, reason, root.active, root.view, root.currentPage, root.searchTerm,
    root.selectedTags, root.selectedCollectionIds, collections.activeCollection?._id, collections.activeCollectionPage, collections.activeCollectionSearchTerm]);
  const existing = refreshes.get(key);
  if (existing) return existing;
  const refresh = refreshWorkspaceCycle(reason, read.session).finally(() => { refreshes.delete(key); });
  refreshes.set(key, refresh);
  return refresh;
}

async function refreshWorkspaceCycle(reason: "write" | "edit" | "focus", session: ReturnType<typeof capturePersonalRead>["session"]): Promise<boolean> {
  const root = useSchematicsStore.getState(), collections = useCollectionsStore.getState();
  if (reason === "edit") {
    if (root.active) return root.fetchSchematics(undefined, true);
    return collections.activeCollection ? Boolean(await collections.fetchCollection(collections.activeCollection._id)) : true;
  }
  if (reason === "focus") {
    const personal = useSchematicPersonalStore.getState();
    if (!session || personal.capability !== "supported" || personal.pending.size) return false;
    if (root.active && root.view === "favorites") return root.fetchSchematics();
    const ids = (root.active ? root.schematics : collections.activeCollection?.schematics ?? []).map((item) => item._id);
    if (!ids.length) return true;
    const refreshed = await personal.refreshMetadata(ids);
    if (!personalSessionCurrent(session)) return false;
    const currentRoot = useSchematicsStore.getState(), currentCollections = useCollectionsStore.getState();
    if (root.active !== currentRoot.active || root.view !== currentRoot.view || root.currentPage !== currentRoot.currentPage ||
        root.searchTerm !== currentRoot.searchTerm || root.selectedTags !== currentRoot.selectedTags || root.selectedCollectionIds !== currentRoot.selectedCollectionIds ||
        collections.activeCollection?._id !== currentCollections.activeCollection?._id ||
        collections.activeCollectionPage !== currentCollections.activeCollectionPage ||
        collections.activeCollectionSearchTerm !== currentCollections.activeCollectionSearchTerm) return refreshed;
    if (refreshed && root.active && !useSchematicsStore.getState().schematics.length) return useSchematicsStore.getState().fetchSchematics();
    if (refreshed && !root.active && collections.activeCollection && !useCollectionsStore.getState().activeCollection?.schematics.length)
      return Boolean(await useCollectionsStore.getState().fetchCollection(collections.activeCollection._id));
    return refreshed;
  }
  const results = await Promise.allSettled([
    root.active ? root.fetchSchematics(undefined, true) : Promise.resolve(true),
    useCollectionsStore.getState().refreshCollectionsAfterWrite(),
    useLibraryStore.getState().fetchTree(),
    useCollectionsStore.getState().fetchCollectionOptions(),
  ]);
  if (session && !personalSessionCurrent(session)) return false;
  return results.every(
    (result, index) =>
      result.status === "fulfilled" &&
      (index === 1
        ? Boolean((result.value as { success: boolean }).success)
        : result.value !== false),
  );
}

const MAX_ARCHIVE_BYTES = 65 * 1024 * 1024;
export async function downloadSchematicArchive(
  ids: string[],
  signal: AbortSignal,
): Promise<void> {
  if (ids.length > 50)
    throw new Error("Select at most 50 schematics for one ZIP download.");
  const response = await customFetch<
    Response | { message?: string; limits?: { originalBytes?: number } }
  >(
    "/schematics/bulk-download",
    "POST",
    JSON.stringify({ schematicIds: ids }),
    { "Content-Type": "application/json" },
    signal,
  );
  if (!(response.data instanceof Response) || !response.data.ok) {
    const error =
      response.data instanceof Response
        ? "Could not download the archive."
        : response.data.message || "Could not download the archive.";
    const limit = !(response.data instanceof Response)
      ? response.data.limits?.originalBytes
      : undefined;
    throw new Error(
      limit
        ? `${error} Current limit: ${Math.floor(limit / 1024 / 1024)} MiB.`
        : error,
    );
  }
  const rawLength = response.data.headers.get("content-length");
  const expected = Number(rawLength);
  if (
    !rawLength ||
    !Number.isSafeInteger(expected) ||
    expected < 1 ||
    expected > MAX_ARCHIVE_BYTES ||
    !response.data.body
  ) {
    await response.data.body?.cancel();
    throw new Error(
      "Archive size is unavailable or exceeds 65 MiB. Select fewer schematics.",
    );
  }
  const chunks: ArrayBuffer[] = [];
  const reader = response.data.body.getReader();
  let received = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > expected || received > MAX_ARCHIVE_BYTES)
        throw new Error("Archive exceeded its declared size.");
      chunks.push(value.slice().buffer);
    }
    signal.throwIfAborted();
    if (received !== expected)
      throw new Error("Archive download was interrupted. Try again.");
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  const url = URL.createObjectURL(
    new Blob(chunks, { type: "application/zip" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "schematics.zip";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
