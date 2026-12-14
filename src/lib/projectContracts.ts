export type Project = {
  _id: string;
  studio_id: string;
  name: string;
  description: string;
  is_pinned: boolean;
  revision: number;
  created_at: string;
  last_updated: string;
};
export type ProjectScope = "all" | "none" | string;
export const isProjectId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f\d]{24}$/i.test(value);
export function parseProject(value: unknown): Project {
  const row = value as Project | null;
  if (
    !row ||
    !isProjectId(row._id) ||
    !isProjectId(row.studio_id) ||
    typeof row.name !== "string" ||
    typeof row.description !== "string" ||
    (row.is_pinned !== undefined && typeof row.is_pinned !== "boolean") ||
    !Number.isSafeInteger(row.revision) ||
    row.revision < 0 ||
    typeof row.created_at !== "string" ||
    typeof row.last_updated !== "string"
  )
    throw new Error("Invalid project response.");
  return row.is_pinned === undefined ? { ...row, is_pinned: false } : row;
}
export function compareProjects(a: Project, b: Project) {
  return (
    Number(b.is_pinned) - Number(a.is_pinned) ||
    Date.parse(b.created_at) - Date.parse(a.created_at) ||
    b._id.localeCompare(a._id)
  );
}
export function projectPermission(
  user: Record<string, unknown> | null,
  action: "read" | "create" | "edit" | "delete",
) {
  return (
    user?.role === "owner" ||
    (user?.permissions as { project?: Record<string, boolean> } | undefined)
      ?.project?.[action] === true
  );
}
export function platformLocation(raw: string | null): string {
  try {
    const value: unknown = raw && JSON.parse(raw);
    if (typeof value !== "string") return "/library";
    if (
      ["/library", "/library/favorites", "/library/frequently-used"].includes(
        value,
      )
    )
      return value;
    if (/^\/projects\/[a-f\d]{24}\/(schematics|models-entities)$/i.test(value)) return value;
    if (value === "/library/models-entities") return value;
    if (/^\/projects\/[a-f\d]{24}$/i.test(value)) return `${value}/schematics`;
  } catch {
    /* Invalid preferences fall back to Library. */
  }
  return "/library";
}
