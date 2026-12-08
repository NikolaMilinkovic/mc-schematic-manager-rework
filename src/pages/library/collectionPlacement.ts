import type { LibraryNode, Placement } from "./libraryTree";

export type DropZone = "before" | "inside" | "after";
export type CollectionPlacement = {
  parent: string | null;
  placement: Placement;
};

export function collectionPlacement(
  source: LibraryNode,
  target: LibraryNode | null,
  zone: DropZone,
  groups: Map<string | null, LibraryNode[]>,
  byId: Map<string, LibraryNode>,
): CollectionPlacement | null {
  // Reject source rows and every descendant, including their before/after zones.
  let ancestor = target;
  while (ancestor) {
    if (ancestor._id === source._id) return null;
    ancestor = ancestor.parent_id
      ? (byId.get(ancestor.parent_id) ?? null)
      : null;
  }
  const parent = !target
    ? null
    : zone === "inside"
      ? target._id
      : target.parent_id;
  if (!target || zone === "inside")
    return source.parent_id === parent
      ? null
      : { parent, placement: { type: "auto" } };
  // Pins stay ahead of unpinned siblings, even during manual reordering.
  if (Boolean(source.is_pinned) !== Boolean(target.is_pinned)) return null;
  const previous = groups.get(parent) ?? [];
  const siblings = previous.filter((node) => node._id !== source._id);
  const index = siblings.findIndex((node) => node._id === target._id);
  if (index < 0) return null;
  const insertion = index + (zone === "after" ? 1 : 0);
  const anchor = siblings[insertion];
  const next = [...siblings];
  next.splice(insertion, 0, source);
  if (
    source.parent_id === parent &&
    previous.every((node, i) => node._id === next[i]?._id)
  )
    return null;
  return {
    parent,
    placement: anchor
      ? { type: "before", collection_id: anchor._id }
      : { type: "end" },
  };
}
