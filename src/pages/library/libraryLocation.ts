import { collectionPath, rememberedCollection, type LibraryNode } from "./libraryTree";
export type LibraryView = "library" | "collection" | "favorites" | "frequently-used";
export function personalViewTitle(view: "favorites" | "frequently-used") {
  return view === "favorites" ? "Favorites" : "Frequently Used";
}
export function rememberedLibraryLocation(raw: string | null, nodes: LibraryNode[]) {
  try {
    const saved: unknown = raw && JSON.parse(raw);
    if (saved && typeof saved === "object") {
      const value = saved as { view?: unknown; id?: unknown };
      if (value.view === "favorites" || value.view === "frequently-used") return { path: `/library/${value.view}`, unavailable: false };
      if (value.view === "library") return { path: "/library", unavailable: false };
      if (value.view === "collection") raw = JSON.stringify(value.id);
    }
  } catch { /* Older/damaged preferences use the existing fallback. */ }
  const remembered = rememberedCollection(raw, nodes);
  return { path: collectionPath(remembered.id), unavailable: remembered.unavailable };
}
