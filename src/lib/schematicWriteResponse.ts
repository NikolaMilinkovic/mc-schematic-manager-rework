import { popupMessage } from "./popupMessage";
import { useTagsStore } from "../store/tags_store";

export type SchematicWriteResponse = {
  code?: string;
  message?: string;
  schematic_id?: string;
  description?: string;
  tags?: string[];
  tag_ids?: string[];
  invalidTagIds?: string[];
  warnings?: string[];
};

export function schematicWriteError(
  data: SchematicWriteResponse,
  fallback: string,
): string {
  if (data?.code === "TAG_SELECTION_UNAVAILABLE") {
    void useTagsStore.getState().fetchTags();
  }
  return typeof data?.message === "string" && data.message
    ? data.message
    : fallback;
}

export function notifySchematicSaved(
  data: SchematicWriteResponse,
  message: string,
): void {
  if (Array.isArray(data?.warnings) && data.warnings.length > 0) {
    popupMessage(
      `${message} Some library links could not be updated. Check collection membership. ${data.warnings.join(" ")}`,
      "warning",
    );
    return;
  }
  popupMessage(message, "success");
}
