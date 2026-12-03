export type LibraryNode = {
  _id: string;
  name: string;
  parent_id: string | null;
  hierarchy_version: number;
};

export type LibraryTree = { studio_id: string; collections: LibraryNode[] };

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
  const nodes = new Map<string, LibraryNode>();
  for (const node of tree.collections) {
    if (
      !node ||
      !isId(node._id) ||
      typeof node.name !== "string" ||
      (node.parent_id !== null && !isId(node.parent_id)) ||
      !Number.isSafeInteger(node.hierarchy_version) ||
      node.hierarchy_version < 0 ||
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
  return { studio_id: tree.studio_id, collections: [...nodes.values()] };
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
): LibraryNode[] {
  return nodes
    .filter((node) => node.parent_id === parent)
    .sort((a, b) => a.name.localeCompare(b.name) || a._id.localeCompare(b._id));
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
