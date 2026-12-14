import { getAuthCredential } from "../../lib/auth";
import customFetch from "../../lib/custom_fetch";
import { platformIdentity } from "../../store/platform_store";
import { modelRequest } from "./modelEntityApi";

export type SelectedFile = {
  id: string; file: File; role: string; path: string; key: string;
  state: "queued" | "uploading" | "attached" | "failed" | "unknown" | "skipped";
  error?: string; uploadId?: string; intent?: Record<string, unknown>; sha256?: string;
};
export type Attachment = { _id: string; filename: string; role: string; path: string; size: number; media_type: string };
export type UploadResult = { upload_id: string; state: string; revision: number | null };

export function selectFiles(files: File[], directory = ""): SelectedFile[] {
  return files.map(file => ({ id: crypto.randomUUID(), key: crypto.randomUUID(), file, role: "other", path: [directory, file.webkitRelativePath || file.name].filter(Boolean).join("/").normalize("NFC"), state: "queued" }));
}
export async function digest(file: File) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()))].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
export async function uploadFile(assetId: string, revision: number, job: SelectedFile, update: (job: SelectedFile) => void): Promise<number> {
  const identity = platformIdentity();
  function current() { if (identity !== platformIdentity()) throw new Error("Account changed. Reload before uploading."); }
  current();
  if (!job.sha256) job.sha256 = await digest(job.file);
  current();
  job.intent ??= { filename: job.file.name, size: job.file.size, sha256: job.sha256, role: job.role, path: job.path, expected_revision: revision };
  update({ ...job, state: "uploading", error: undefined });
  if (!job.uploadId) {
    const reserved = await modelRequest(`/model-entities/${assetId}/uploads`, "POST", job.intent, { "Idempotency-Key": job.key }) as UploadResult;
    current(); job.uploadId = reserved.upload_id;
  }
  update({ ...job, state: "uploading" });
  let status = await modelRequest(`/asset-uploads/${job.uploadId}`) as UploadResult;
  current();
  if (status.state === "stored") {
    status = await modelRequest(`/asset-uploads/${job.uploadId}/attach`, "POST", { expected_revision: revision }, { "Idempotency-Key": crypto.randomUUID() }) as UploadResult;
  } else if (status.state === "uploading") {
    throw new Error("Upload still in progress. Check again before retrying.");
  } else if (status.state === "canceled") {
    throw new Error("Upload was canceled. Remove this file and select it again.");
  } else if (status.state !== "complete") {
    const form = new FormData(); form.append("file", job.file);
    const response = await customFetch<UploadResult & { message?: string }>(`/asset-uploads/${job.uploadId}/content`, "PUT", form,
      { authorization: getAuthCredential()! }, undefined, { timeoutMs: 300000 });
    current();
    if (response.status !== 200) throw Object.assign(new Error(response.data?.message ?? "File upload failed. Check status before retrying."), { status: response.status, code: (response.data as { code?: string }).code });
    status = response.data;
  }
  current();
  if (status.state !== "complete" || !Number.isSafeInteger(status.revision)) throw new Error("Attachment result is unconfirmed. Retry to check status.");
  update({ ...job, state: "attached", error: undefined });
  return status.revision!;
}
