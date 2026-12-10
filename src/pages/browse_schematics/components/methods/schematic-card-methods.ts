import { beginUploadAwareCopy } from "../../../../lib/uploadWorkspaceRefresh";
import customFetch from "../../../../lib/custom_fetch";
import { popupMessage } from "../../../../lib/popupMessage";
import { recordSchematicRetrieval, RETRIEVAL_RECEIPT_LIFETIME_MS } from "../../../../lib/schematicRetrievals";
import { personalRequest, personalSessionCurrent, syncPersonalScope, useSchematicPersonalStore } from "../../../../store/schematic_personal_store";

type DownloadSchematicParams = {
  schematicId: string;
  schematicName: string;
  originalFileName?: string;
};

export async function downloadSchematicAction({
  schematicId,
  schematicName,
  originalFileName,
}: DownloadSchematicParams): Promise<boolean> {
  try {
    const response = await customFetch<Response>(
      `/schematics/${schematicId}/file`,
      "GET",
    );

    if (!(response.data instanceof Response) || !response.data.ok) {
      popupMessage("Failed to download schematic.", "error");
      return false;
    }

    const blob = await response.data.blob();
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download =
      originalFileName ?? `${schematicName.replaceAll(" ", "-")}.schem`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);

    popupMessage("Download started.", "success");
    return true;
  } catch {
    popupMessage("Failed to download schematic.", "error");
    return false;
  }
}

export async function copySchematicStringAction(
  schematicId: string,
  options: { signal?: AbortSignal; isCurrent?: () => boolean } = {},
): Promise<boolean> {
  const session = syncPersonalScope();
  const isCurrent = () =>
    personalSessionCurrent(session) && !options.signal?.aborted && (options.isCurrent?.() ?? true);
  const endCopy = beginUploadAwareCopy();
  try {
    if (!session || !isCurrent()) return false;
    const expiresAt = Date.now() + RETRIEVAL_RECEIPT_LIFETIME_MS;
    const response = await personalRequest<string>(session,
      `/schematics/${schematicId}/fawe-string`,
      "GET",
      undefined,
      { signal: options.signal, responseType: "text" },
    );
    if (!isCurrent()) return false;
    if (response.status >= 400) throw new Error("Schematic copy failed.");

    const displayUrl = response.data ?? "";

    if (!isCurrent()) return false;
    if (!displayUrl.trim()) {
      popupMessage("Failed to get schematic string.", "error");
      return false;
    }

    await navigator.clipboard.writeText(displayUrl);
    if (personalSessionCurrent(session)) {
      void recordSchematicRetrieval(session, schematicId, response.headers.get("X-Schematic-Retrieval-Receipt"), expiresAt);
    }
    // Clipboard success survives visual cancellation; callers still scope their feedback.
    return true;
  } catch {
    if (!isCurrent()) return false;
    popupMessage("Failed to copy schematic string.", "error");
    return false;
  } finally { endCopy(); }
}

export async function deleteSchematicAction(
  schematicId: string,
): Promise<boolean> {
  const session = syncPersonalScope();
  try {
    const response = await customFetch<unknown>(
      `/schematics/${schematicId}`,
      "DELETE",
    );

    if (response.status === 200 || response.status === 201) {
      if (personalSessionCurrent(session)) useSchematicPersonalStore.getState().forget([schematicId]);
      popupMessage("Schematic deleted.", "success");
      return true;
    }

    popupMessage("Failed to delete schematic.", "error");
    return false;
  } catch {
    popupMessage("Failed to delete schematic.", "error");
    return false;
  }
}

export async function removeSchematicFromCollectionAction(
  schematicId: string,
  collectionId: string,
): Promise<boolean> {
  try {
    const formData = new FormData();
    formData.append("collectionId", collectionId);

    const response = await customFetch<unknown>(
      `/remove-schematic-from-collection/${schematicId}`,
      "POST",
      formData,
    );

    if (response.status === 200 || response.status === 201) {
      popupMessage("Schematic removed from collection.", "success");
      return true;
    }

    popupMessage("Failed to remove schematic from collection.", "error");
    return false;
  } catch {
    popupMessage("Failed to remove schematic from collection.", "error");
    return false;
  }
}
