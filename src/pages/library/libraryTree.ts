export type LibraryNode = {
  _id: string;
  name: string;
  parent_id: string | null;
  hierarchy_version: number;
  child_sort_mode?: SortMode;
  sort_order?: number;
  is_pinned?: boolean;
};

export type SortMode = "alphabetical" | "manual";
export type Placement = { type: "auto" | "end" } | { type: "before"; collection_id: string };
export type LibraryTree = {
  studio_id: string;
  collections: LibraryNode[];
  ordering_version?: number;
  layout_version?: number;
  root_sort_mode?: SortMode;
};

const isId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f\d]{24}$/i.test(value);

export function parseLibraryTree(value: unknown): LibraryTree {
  if (!value || typeof value !== "object")
    throw new Error("Invalid collection tree.");
  const tree = value as Partial<LibraryTree>;
  if (!isId(tree.studio_id) || !Array.isArray(tree.collections)) {
    throw new Error(
      "Could not load the collection tree. Update the API and retry.",
    );
  }
  if (tree.ordering_version !== undefined && tree.ordering_version !== 1)
    throw new Error("Collection ordering API is incompatible. Reload after updating the API.");
  if (tree.ordering_version === 1 &&
      (!Number.isSafeInteger(tree.layout_version) || tree.layout_version! < 0 ||
       !["alphabetical", "manual"].includes(tree.root_sort_mode ?? "")))
    throw new Error("Invalid collection ordering metadata.");
  const nodes = new Map<string, LibraryNode>();
  for (const node of tree.collections) {
    if (
      !node ||
      !isId(node._id) ||
      typeof node.name !== "string" ||
      (node.parent_id !== null && !isId(node.parent_id)) ||
      !Number.isSafeInteger(node.hierarchy_version) ||
      node.hierarchy_version < 0 ||
      (node.child_sort_mode !== undefined && !["alphabetical", "manual"].includes(node.child_sort_mode)) ||
      (node.sort_order !== undefined && (!Number.isSafeInteger(node.sort_order) || node.sort_order < 0)) ||
      (node.is_pinned !== undefined && typeof node.is_pinned !== "boolean") ||
      nodes.has(node._id)
    ) {
      throw new Error("Invalid collection tree. Reload the library.");
    }
    nodes.set(node._id, node);
  }
  const depths = new Map<string, number>();
  for (const node of nodes.values()) {
    const path: string[] = [];
    const seen = new Set<string>();
    let cursor: string | null = node._id;
    while (cursor !== null && !depths.has(cursor)) {
      const current = nodes.get(cursor);
      if (!current || seen.has(cursor))
        throw new Error(
          "Collection hierarchy is unavailable. Reload the library.",
        );
      seen.add(cursor);
      path.push(cursor);
      cursor = current.parent_id;
    }
    let depth = cursor === null ? 0 : depths.get(cursor)!;
    while (path.length) {
      if (++depth > 64)
        throw new Error("Collection hierarchy exceeds 64 levels.");
      depths.set(path.pop()!, depth);
    }
  }
  return {
    studio_id: tree.studio_id, collections: [...nodes.values()],
    ordering_version: tree.ordering_version, layout_version: tree.layout_version,
    root_sort_mode: tree.root_sort_mode,
  };
}

export function collectionPath(id?: string | null): string {
  return id ? `/library/collections/${encodeURIComponent(id)}` : "/library";
}

export function collectionAncestors(
  nodes: LibraryNode[],
  id?: string,
): LibraryNode[] {
  const byId = new Map(nodes.map((node) => [node._id, node]));
  const path: LibraryNode[] = [];
  const seen = new Set<string>();
  let cursor = id ? byId.get(id) : undefined;
  while (cursor && !seen.has(cursor._id)) {
    seen.add(cursor._id);
    path.unshift(cursor);
    cursor = cursor.parent_id ? byId.get(cursor.parent_id) : undefined;
  }
  return path;
}

export function collectionChildren(
  nodes: LibraryNode[],
  parent: string | null,
  rootMode: SortMode = "alphabetical",
): LibraryNode[] {
  const mode = parent === null ? rootMode : nodes.find((node) => node._id === parent)?.child_sort_mode;
  return nodes
    .filter((node) => node.parent_id === parent)
    .sort((a, b) => compareCollections(a, b, mode));
}

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
function compareCollections(a: LibraryNode, b: LibraryNode, mode?: SortMode) {
  return Number(b.is_pinned === true) - Number(a.is_pinned === true) ||
    (mode === "manual" ? (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity) : 0) ||
    collator.compare(a.name, b.name) || a._id.localeCompare(b._id);
}

export function indexCollectionChildren(nodes: LibraryNode[], rootMode: SortMode = "alphabetical") {
  const byId = new Map(nodes.map((node) => [node._id, node]));
  const groups = new Map<string | null, LibraryNode[]>();
  for (const node of nodes) {
    const group = groups.get(node.parent_id) ?? [];
    group.push(node);
    groups.set(node.parent_id, group);
  }
  for (const [parent, group] of groups)
    group.sort((a, b) => compareCollections(a, b, parent === null ? rootMode : byId.get(parent)?.child_sort_mode));
  return groups;
}

export function moveDestinations(
  nodes: LibraryNode[],
  movingId: string,
): LibraryNode[] {
  return nodes.filter(
    (node) =>
      !collectionAncestors(nodes, node._id).some(
        (ancestor) => ancestor._id === movingId,
      ),
  );
}

export function libraryStorageKey(account: string, studio: string): string {
  return `library:last-collection:${encodeURIComponent(account)}:${studio}`;
}

export function rememberedCollection(
  raw: string | null,
  nodes: LibraryNode[],
): { id: string | null; unavailable: boolean } {
  if (!raw) return { id: null, unavailable: false };
  try {
    const id: unknown = JSON.parse(raw);
    if (id === null) return { id: null, unavailable: false };
    if (isId(id) && nodes.some((node) => node._id === id))
      return { id, unavailable: false };
  } catch {
    /* Ignore a damaged browser preference. */
  }
  return { id: null, unavailable: true };
}
