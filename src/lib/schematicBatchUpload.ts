import { waitForUploadVisibility } from "./uploadVisibility";
import { retryAfterMs } from "./schematicOperationGate";
import customFetch from "./custom_fetch";
import { encodeToBlurHash } from "./imageUtils";
import { schematicWriteError, type SchematicWriteResponse } from "./schematicWriteResponse";
import type { SchematicRendererInlineHandle } from "../components/schematicRendererInline/SchematicRendererInline";
import type { Collection } from "../pages/upload_schematics/components/collectionsPicker/CollectionsPicker";
import type { Schematic } from "../store/schematic_store";
import { useTagsStore } from "../store/tags_store";

export function uploadSummary(value: Schematic): Schematic {
  return { _id: value._id, name: value.name, description: value.description,
    ...(value.project_id !== undefined ? { project_id: value.project_id } : {}),
    ...(value.__v !== undefined ? { __v: value.__v } : {}),
    tags: value.tags ?? [], tag_ids: value.tag_ids ?? [], created_at: value.created_at,
    original_file_name: value.original_file_name };
}

export type PreparedBatchUpload = { form: FormData; schematic: Omit<Schematic, "_id"> };

export function uploadDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Could not read preview image."));
    reader.readAsDataURL(blob);
  });
}

export async function uploadBatchItem(
  file: File,
  preview: SchematicRendererInlineHandle | null,
  collections: Collection[],
  signal: AbortSignal,
  report: (stage: string) => void,
  savedId?: string,
  cached?: PreparedBatchUpload,
  projectId?: string | null,
): Promise<{ schematic: Schematic; warnings: string[] }> {
  signal.throwIfAborted();
  // A previous response may have reported an uncertain commit with its asset ID.
  if (savedId) {
    const saved = await customFetch<Schematic>(`/schematics/${savedId}`, "GET", undefined, {}, signal);
    signal.throwIfAborted();
    if (saved.status === 200 && saved.data?._id === savedId) {
      return { schematic: uploadSummary(saved.data), warnings: ["Previous save recovered. Check collection membership."] };
    }
    if (saved.status !== 404) throw Object.assign(new Error("Could not confirm the previous save. Check Library before uploading again."), { unconfirmed: true });
  }
  let prepared = cached;
  if (!prepared) {
    if (!preview) throw new Error("Preview unavailable.");
    await waitForUploadVisibility(signal);
    report("Generating details");
    const images = await Promise.all((await preview.captureViews(signal)).map(uploadDataUrl));
    signal.throwIfAborted();
    const generated = await customFetch<{ name?: string; description?: string; tag_ids?: string[]; message?: string; code?: string; retryable?: boolean }>(
      "/schematics/generate-metadata", "POST", JSON.stringify({ images }),
      { "Content-Type": "application/json" }, signal, { background: true, onWaiting: () => report("Waiting for upload slot"), onStarted: () => report("Generating details") },
    );
    signal.throwIfAborted();
    if (generated.status !== 200) {

      throw Object.assign(new Error(generated.data?.message || "Could not generate details."), {
        code: generated.data?.code, phase: "metadata", httpStatus: generated.status,
        retryable: generated.data?.retryable ?? ![400, 401, 403, 404].includes(generated.status),
        retryAfterMs: retryAfterMs(generated.headers?.get("Retry-After"), generated.status === 429 ? 60000 : 2000),
      });
    }
    const details = generated.data;
    if (!details?.name?.trim() || typeof details.description !== "string" ||
        !Array.isArray(details.tag_ids) || details.tag_ids.some(id => typeof id !== "string")) {
      throw Object.assign(new Error("Generated details were invalid."), { code: "SCHEMATIC_METADATA_INVALID", phase: "metadata", retryable: false });
    }
    if (!useTagsStore.getState().hasLoaded) await useTagsStore.getState().fetchTags();
    signal.throwIfAborted();
    const allowed = new Set(useTagsStore.getState().tags.map(tag => tag._id));
    const tagIds = [...new Set(details.tag_ids.filter(id => allowed.has(id)))];
    if (!tagIds.length) throw Object.assign(new Error("No valid studio tags were generated. Upload this file manually to choose tags."), { code: "TAG_REQUIRED", phase: "metadata", retryable: false });
    await waitForUploadVisibility(signal);
    report("Preparing thumbnail");
    const thumbnail = await preview.captureImage();
    signal.throwIfAborted();
    const image = await uploadDataUrl(thumbnail);
    const { blurHash, width, height } = await encodeToBlurHash(thumbnail);
    signal.throwIfAborted();
    const form = new FormData();
    form.append("schematicFile", file);
    form.append("schematicName", details.name.trim());
    form.append("description", details.description.trim());
    form.append("tag_ids", JSON.stringify(tagIds));
    form.append("collectionsList", JSON.stringify(collections));
    if (projectId !== undefined) form.append("project_id", projectId ?? "null");
    form.append("image", image);
    form.append("blurHash", blurHash);
    form.append("blurHashWidth", String(width));
    form.append("blurHashHeight", String(height));
    prepared = { form, schematic: {
      name: details.name.trim(), description: details.description.trim(),
      tags: useTagsStore.getState().tags.filter(tag => tagIds.includes(tag._id)).map(tag => tag.name),
      tag_ids: tagIds, original_file_name: file.name, created_at: new Date().toISOString(),
      blur_hash: { hash: blurHash, width, height },
      ...(projectId !== undefined ? { project_id: projectId, __v: 0 } : {}),
    } };
  }
  report("Uploading");
  let writeResponseReceived = false;
  try {
    const response = await customFetch<SchematicWriteResponse>("/schematics/upload", "POST", prepared.form, {}, signal, { background: true, onWaiting: () => report("Waiting for upload slot"), onStarted: () => report("Uploading") });
    writeResponseReceived = true;
    signal.throwIfAborted();
    if (response.status !== 201 || !response.data?.schematic_id) {
      throw Object.assign(new Error(schematicWriteError(response.data,
        response.status === 409 ? "This upload conflicts with the current library state." : "Upload failed.")), {
        code: response.data?.code, phase: "upload", httpStatus: response.status,
        retryable: ![400, 401, 403, 404, 409, 413, 422].includes(response.status) || response.data?.code === "SCHEMATIC_SAVE_UNCERTAIN",
        savedId: response.data?.code === "SCHEMATIC_SAVE_UNCERTAIN" ? response.data.schematic_id : undefined,
        unconfirmed: response.data?.code === "SCHEMATIC_SAVE_UNCERTAIN" || response.status === 201,
        retryAfterMs: retryAfterMs(response.headers?.get("Retry-After"), 2000),
      });
    }
    return {
      schematic: {
        ...prepared.schematic, _id: response.data.schematic_id,
        description: response.data.description ?? prepared.schematic.description,
        tags: response.data.tags ?? prepared.schematic.tags,
        tag_ids: response.data.tag_ids ?? prepared.schematic.tag_ids,
      },
      warnings: response.data.warnings ?? [],
    };
  } catch (error) {
    throw Object.assign(error instanceof Error ? error : new Error("Upload failed."), { prepared,
      unconfirmed: !writeResponseReceived || Boolean((error as { unconfirmed?: boolean })?.unconfirmed) });
  }
}
