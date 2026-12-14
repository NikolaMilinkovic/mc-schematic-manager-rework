import customFetch from "../../lib/custom_fetch";
import { getAuthCredential } from "../../lib/auth";
import { platformIdentity } from "../../store/platform_store";
import type { Attachment } from "./entityFiles";

export async function loadAssetFiles(assetId: string, revision: number, attachments: Attachment[], maxBytes: number, signal: AbortSignal): Promise<Map<string, Blob>> {
  const identity = platformIdentity();
  if (!attachments.length) return new Map();
  const result = await customFetch<Response | { message?: string }>(`/model-entities/${assetId}/files?revision=${revision}`, "GET", undefined, { authorization: getAuthCredential()! }, signal);
  if (result.status !== 200 || !(result.data instanceof Response)) throw new Error((result.data as { message?: string })?.message || "Could not load asset files.");
  const response = result.data, type = response.headers.get("content-type");
  if (!response.body || !type?.startsWith("multipart/form-data;") || Number(response.headers.get("content-length")) > maxBytes + 1048576) throw new Error("Invalid asset file bundle.");
  let bytes = 0;
  const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > maxBytes + 1048576) controller.error(new Error("Asset files exceed the memory limit."));
      else controller.enqueue(chunk);
    },
  }));
  const form = await new Response(body, { headers: { "content-type": type } }).formData();
  if (signal.aborted || identity !== platformIdentity()) throw new DOMException("Asset view closed", "AbortError");
  const raw = form.get("manifest");
  if (typeof raw !== "string") throw new Error("Invalid asset file manifest.");
  const manifest = JSON.parse(raw) as { asset_id: string; revision: number; files: { id: string; size: number }[] } | null;
  if (!manifest || manifest.asset_id !== assetId || manifest.revision !== revision || !Array.isArray(manifest.files) || manifest.files.length !== attachments.length || [...form.keys()].length !== attachments.length + 1) throw new Error("Asset files changed. Reload files before continuing.");
  const files = new Map<string, Blob>();
  let total = 0;
  for (const entry of manifest.files) {
    if (!entry || typeof entry.id !== "string") throw new Error("Invalid asset file manifest.");
    const expected = attachments.find(file => file._id === entry.id), blob = form.get(entry.id);
    if (!expected || files.has(entry.id) || !(blob instanceof Blob) || blob.size !== expected.size || entry.size !== blob.size) throw new Error("Asset file bundle is incomplete.");
    total += blob.size;
    if (total > maxBytes) throw new Error("Asset files exceed the memory limit.");
    files.set(entry.id, blob);
  }
  return files;
}
