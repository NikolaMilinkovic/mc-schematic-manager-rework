import { create } from "zustand";
import customFetch from "../lib/custom_fetch";
import { useUserStore } from "./user_store";
import {
  parseLibraryTree,
  collectionChildren,
  type LibraryNode,
  type Placement,
  type SortMode,
} from "../pages/library/libraryTree";

type MoveResult = {
  success: boolean;
  message: string;
};
type LibraryState = {
  nodes: LibraryNode[];
  studioId: string | null;
  hasLoaded: boolean;
  isLoading: boolean;
  isMoving: boolean;
  error: string | null;
  accountEpoch: number;
  supportsOrdering: boolean;
  layoutVersion: number;
  rootSortMode: SortMode;
  placementUncertain: boolean;
  fetchTree: (options?: { background?: boolean; canInstall?: () => boolean }) => Promise<boolean>;
  moveCollection: (
    node: LibraryNode,
    parentId: string | null,
  ) => Promise<MoveResult>;
  placeCollection: (node: LibraryNode, parentId: string | null, placement: Placement, version?: number) => Promise<MoveResult>;
  resetOrder: (parentId: string | null, version?: number) => Promise<MoveResult>;
  setPinned: (node: LibraryNode, pinned: boolean, version?: number) => Promise<MoveResult>;
};

let requestVersion = 0;
let pendingLayout: { done: Promise<void>; finish: () => void } | null = null;
export function libraryAccountKey(): string | null {
  const user = useUserStore.getState().activeUser;
  return user
    ? `${String(user.role)}:${String(user._id)}:${String(user.parent_user_id ?? "")}`
    : null;
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  nodes: [],
  studioId: null,
  hasLoaded: false,
  isLoading: false,
  isMoving: false,
  error: null,
  accountEpoch: 0,
  supportsOrdering: false,
  layoutVersion: 0,
  rootSortMode: "alphabetical",
  placementUncertain: false,
  fetchTree: async (options) => {
    const account = libraryAccountKey();
    if (!account) return false;
    const epoch = get().accountEpoch;
    // Reads requested during a write must see its final state, never replace
    // the optimistic tree with a snapshot taken before the write commits.
    while (pendingLayout) {
      await pendingLayout.done;
      if (account !== libraryAccountKey() || epoch !== get().accountEpoch) return false;
    }
    if (account !== libraryAccountKey() || epoch !== get().accountEpoch) return false;
    const version = ++requestVersion;
    const isCurrent = () =>
      account === libraryAccountKey() &&
      epoch === get().accountEpoch &&
      version === requestVersion && (!options?.canInstall || options.canInstall());
    if (!options?.background) set({ isLoading: true, error: null });
    try {
      const response = await customFetch<{ message?: string }>(
        "/collections/tree",
        "GET",
      );
      if (!isCurrent()) return false;
      if (response.status >= 400)
        throw new Error(
          response.data?.message || "Could not load collections.",
        );
      const tree = parseLibraryTree(response.data);
      if (get().supportsOrdering && tree.ordering_version !== 1)
        throw new Error("Collection ordering API is unavailable. Update every API process and retry.");
      set({
        nodes: tree.collections,
        studioId: tree.studio_id,
        hasLoaded: true,
        isLoading: false,
        error: null,
        supportsOrdering: tree.ordering_version === 1,
        layoutVersion: tree.layout_version ?? 0,
        rootSortMode: tree.root_sort_mode ?? "alphabetical",
        placementUncertain: false,
      });
      return true;
    } catch (error) {
      if (isCurrent() && !options?.background)
        set({
          isLoading: false,
          error:
            error instanceof Error
              ? error.message
              : "Could not load collections.",
        });
      return false;
    }
  },
  moveCollection: (node, parentId) => get().supportsOrdering
    ? get().placeCollection(node, parentId, { type: "auto" })
    : saveLayout(
        `/collections/${node._id}/parent`,
        { parent_id: parentId, version: node.hierarchy_version },
        (state) => previewPlacement(state, node._id, parentId, { type: "auto" }),
        false,
      ),
  placeCollection: (node, parentId, placement, version) => saveLayout(
    `/collections/${node._id}/placement`,
    { parent_id: parentId, placement, layout_version: version ?? get().layoutVersion },
    (state) => previewPlacement(state, node._id, parentId, placement),
  ),
  resetOrder: (parentId, version) => saveLayout("/collections/order", {
    parent_id: parentId, mode: "alphabetical", layout_version: version ?? get().layoutVersion,
  }, (state) => ({
    nodes: state.nodes.map((node) => {
      const next = { ...node };
      if (node.parent_id === parentId) delete next.sort_order;
      if (node._id === parentId) next.child_sort_mode = "alphabetical";
      return next;
    }),
    rootSortMode: parentId === null ? "alphabetical" : state.rootSortMode,
  })),
  setPinned: (node, pinned, version) => saveLayout(`/collections/${node._id}/pin`, {
    is_pinned: pinned, layout_version: version ?? get().layoutVersion,
  }, (state) => ({
    nodes: state.nodes.map((item) => item._id === node._id ? { ...item, is_pinned: pinned } : item),
    rootSortMode: state.rootSortMode,
  })),
}));

type CollectionLayout = Pick<LibraryState, "nodes" | "rootSortMode">;

function previewPlacement(state: LibraryState, id: string, parent: string | null, placement: Placement): CollectionLayout {
  const node = state.nodes.find((item) => item._id === id);
  if (!node || (parent !== null && !state.nodes.some((item) => item._id === parent)))
    throw new Error("Collection is unavailable. Reload the tree.");
  const sameParent = node.parent_id === parent;
  if (sameParent && placement.type === "auto") return state;
  const mode = (parentId: string | null) => parentId === null
    ? state.rootSortMode : state.nodes.find((item) => item._id === parentId)?.child_sort_mode;
  const previous = collectionChildren(state.nodes, parent, state.rootSortMode);
  const destination = previous.filter((item) => item._id !== id);
  const index = placement.type === "before"
    ? destination.findIndex((item) => item._id === placement.collection_id) : destination.length;
  if (index < 0) throw new Error("The placement target is unavailable. Reload the tree.");
  destination.splice(index, 0, node);
  if (placement.type !== "auto" && destination.some((item, i) =>
    i > 0 && item.is_pinned === true && destination[i - 1].is_pinned !== true,
  )) throw new Error("Pinned collections must stay above unpinned collections.");
  if (sameParent && destination.every((item, i) => item._id === previous[i]?._id)) return state;
  const manual = placement.type !== "auto" || mode(parent) === "manual";
  const ranks = new Map<string, number>();
  if (manual) destination.forEach((item, i) => ranks.set(item._id, i));
  if (!sameParent && mode(node.parent_id) === "manual")
    collectionChildren(state.nodes, node.parent_id, state.rootSortMode)
      .filter((item) => item._id !== id).forEach((item, i) => ranks.set(item._id, i));
  return {
    nodes: state.nodes.map((item) => {
      const next = { ...item };
      if (item._id === id) {
        next.parent_id = parent;
        if (!sameParent) next.hierarchy_version++;
        if (!manual) delete next.sort_order;
      }
      if (ranks.has(item._id)) next.sort_order = ranks.get(item._id);
      if (manual && item._id === parent) next.child_sort_mode = "manual";
      return next;
    }),
    rootSortMode: manual && parent === null ? "manual" : state.rootSortMode,
  };
}

async function saveLayout(
  path: string,
  payload: object,
  preview: (state: LibraryState) => CollectionLayout,
  requireOrdering = true,
): Promise<MoveResult> {
  const initial = useLibraryStore.getState();
  const account = libraryAccountKey();
  const current = () => account === libraryAccountKey() && initial.accountEpoch === useLibraryStore.getState().accountEpoch;
  if (!account || !initial.hasLoaded || initial.isMoving || initial.isLoading || initial.error || initial.placementUncertain || (requireOrdering && !initial.supportsOrdering))
    return { success: false, message: "Reload the collection tree before organizing collections." };
  let optimistic: CollectionLayout;
  try {
    optimistic = preview(initial);
    parseLibraryTree({ studio_id: initial.studioId, collections: optimistic.nodes });
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : "Invalid collection placement." };
  }
  let finish = () => {};
  const done = new Promise<void>((resolve) => { finish = resolve; });
  const pending = { done, finish };
  pendingLayout = pending;
  requestVersion++;
  useLibraryStore.setState({ nodes: optimistic.nodes, rootSortMode: optimistic.rootSortMode, isMoving: true });
  const rollback = (uncertain: boolean) => {
    if (current()) useLibraryStore.setState({ nodes: initial.nodes, rootSortMode: initial.rootSortMode, placementUncertain: uncertain });
  };
  try {
    const response = await customFetch<{ message?: string; layout_version?: number }>(path, "PATCH", JSON.stringify(payload), { "Content-Type": "application/json" });
    if (!current()) return { success: false, message: "Account changed. Reload the library." };
    if (response.status >= 500 || (response.status < 400 && requireOrdering &&
      (!Number.isSafeInteger(response.data?.layout_version) || response.data.layout_version! < initial.layoutVersion))) {
      rollback(true);
      return { success: false, message: "Could not confirm collection order. Reload the tree and review before retrying." };
    }
    if (response.status >= 400) {
      rollback(response.status === 409);
      const message = response.data?.message?.trim();
      return { success: false, message: response.status === 404 && (!message || /^not found$/i.test(message))
        ? "This collection action is unavailable on the server. Restart or update the backend and retry."
        : message || "Could not save collection order." };
    }
    if (Number.isSafeInteger(response.data?.layout_version))
      useLibraryStore.setState({ layoutVersion: response.data.layout_version });
    return { success: true, message: response.data?.message || "Collection order saved." };
  } catch {
    rollback(true);
    return { success: false, message: "Could not confirm collection order. Reload the tree and review before retrying." };
  } finally {
    if (current()) useLibraryStore.setState({ isMoving: false });
    if (pendingLayout === pending) pendingLayout = null;
    pending.finish();
  }
}

useUserStore.subscribe((state, previous) => {
  const key = (user: typeof state.activeUser) =>
    user
      ? `${String(user.role)}:${String(user._id)}:${String(user.parent_user_id ?? "")}`
      : null;
  if (key(state.activeUser) !== key(previous.activeUser)) {
    requestVersion++;
    pendingLayout?.finish();
    pendingLayout = null;
    useLibraryStore.setState((state) => ({
      nodes: [],
      studioId: null,
      hasLoaded: false,
      isLoading: false,
      isMoving: false,
      error: null,
      supportsOrdering: false,
      layoutVersion: 0,
      rootSortMode: "alphabetical",
      placementUncertain: false,
      accountEpoch: state.accountEpoch + 1,
    }));
  }
});
