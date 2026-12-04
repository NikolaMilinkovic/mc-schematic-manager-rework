import customFetch from "./custom_fetch";
import { useSchematicsStore } from "../store/schematic_store";
import { useCollectionsStore } from "../store/collections_store";
import { libraryAccountKey, useLibraryStore } from "../store/library_store";
import type { SelectionDialog } from "../pages/browse_schematics/components/selectionState";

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

export async function runSchematicBulkAction(
  dialog: SelectionDialog,
  destinationId?: string,
): Promise<BulkResult> {
  const account = libraryAccountKey() ?? "anonymous";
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
    return {
      ...result,
      warnings: Array.isArray(result.warnings) ? result.warnings : [],
    };
  } catch {
    return unknown();
  }
}

export async function refreshSchematicWorkspace(
  account = libraryAccountKey(),
): Promise<boolean> {
  if (!account || libraryAccountKey() !== account) return false;
  const results = await Promise.allSettled([
    useSchematicsStore.getState().fetchSchematics(),
    useCollectionsStore.getState().refreshCollectionsAfterWrite(),
    useLibraryStore.getState().fetchTree(),
    useCollectionsStore.getState().fetchCollectionOptions(),
  ]);
  if (libraryAccountKey() !== account) return false;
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
