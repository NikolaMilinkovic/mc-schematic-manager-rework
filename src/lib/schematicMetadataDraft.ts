export type SchematicMetadataDraft = {
  name: string;
  description: string;
  tag_ids: string[];
};

export function fillEmptyMetadata(
  current: SchematicMetadataDraft,
  initial: SchematicMetadataDraft,
  generated: SchematicMetadataDraft,
): SchematicMetadataDraft {
  return {
    name: initial.name.trim() || current.name.trim() ? current.name : generated.name,
    description: initial.description.trim() || current.description.trim() ? current.description : generated.description,
    tag_ids: initial.tag_ids.length || current.tag_ids.length ? current.tag_ids : generated.tag_ids,
  };
}
