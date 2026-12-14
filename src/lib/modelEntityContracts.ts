import { isProjectId } from "./projectContracts.ts";

export type ModelEntity = {
  _id: string;
  studio_id: string;
  project_id: string | null;
  name: string;
  description: string;
  kind: "model" | "entity";
  revision: number;
  created_at: string;
  last_updated: string;
  planned: boolean;
  file_count: number;
  folders?: string[];
  attachments?: import("../pages/model_entities/entityFiles").Attachment[];
};
export type ModelEntityFields = Pick<ModelEntity, "name" | "description" | "kind">;

export function parseModelEntity(value: unknown): ModelEntity {
  const row = value as ModelEntity | null;
  if (!row || !isProjectId(row._id) || !isProjectId(row.studio_id) ||
    (row.project_id !== null && !isProjectId(row.project_id)) ||
    (row.folders !== undefined && (!Array.isArray(row.folders) || row.folders.some(path => typeof path !== "string"))) ||
    typeof row.name !== "string" || typeof row.description !== "string" ||
    !["model", "entity"].includes(row.kind) ||
    !Number.isSafeInteger(row.revision) || row.revision < 0 ||
    typeof row.created_at !== "string" || typeof row.last_updated !== "string" ||
    typeof row.planned !== "boolean" || !Number.isSafeInteger(row.file_count) || row.file_count < 0) {
    throw new Error("Invalid model/entity response. Reload before continuing.");
  }
  return row;
}

export function modelEntityPermission(user: Record<string, unknown> | null, action: "read" | "create" | "edit" | "delete" | "download") {
  const grants = (user?.permissions as { model_entity?: Record<string, boolean> } | undefined)?.model_entity;
  return user?.role === "owner" || (grants?.read === true && grants[action] === true);
}

export function modelEntityReturnPath(value: unknown, projectId: string | null = null) {
  if (typeof value === "string" && /^\/(?:library\/models-entities|projects\/[a-f\d]{24}\/models-entities)(?:\?[^#]*)?$/i.test(value)) return value;
  return projectId && isProjectId(projectId) ? `/projects/${projectId}/models-entities` : "/library/models-entities";
}
