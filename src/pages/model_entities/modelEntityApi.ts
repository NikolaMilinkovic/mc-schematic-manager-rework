import { platformIdentity, projectRequest } from "../../store/platform_store";
import { parseModelEntity, type ModelEntity, type ModelEntityFields } from "../../lib/modelEntityContracts";

import type { SelectedFile } from "./entityFiles";

export type CreateIntent = { key: string; fields: ModelEntityFields; project_id: string | null; files?: SelectedFile[]; folders?: string[]; saved?: ModelEntity };
let pendingIdentity: string | null = null;
let pendingCreate: CreateIntent | null = null;

export function createIntent(value?: CreateIntent | null) {
  const identity = platformIdentity();
  if (identity !== pendingIdentity) {
    pendingIdentity = identity;
    pendingCreate = null;
  }
  if (value !== undefined) pendingCreate = value;
  return pendingCreate;
}

export async function modelRequest(path: string, method = "GET", body?: unknown, headers?: Record<string, string>) {
  const result = await projectRequest<unknown>(path, method, body, headers);
  if (result.status < 200 || result.status >= 300) {
    const error = result.data as { message?: string; code?: string } | undefined;
    throw Object.assign(new Error(error?.message || "Could not complete the model/entity request."), {
      status: result.status, code: error?.code,
      uncertain: result.status >= 500 || error?.code === "MODEL_ENTITY_WRITE_UNCERTAIN",
    });
  }
  return result.data;
}

export async function getModelEntity(id: string) {
  return parseModelEntity(await modelRequest(`/model-entities/${id}`));
}
