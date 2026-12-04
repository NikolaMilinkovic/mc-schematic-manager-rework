import { create } from "zustand";
import customFetch from "../lib/custom_fetch";
import { useUserStore } from "./user_store";
import {
  parseLibraryTree,
  type LibraryNode,
  type Placement,
  type SortMode,
} from "../pages/library/libraryTree";

type MoveResult = {
  success: boolean;
  message: string;
  refreshFailed?: boolean;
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
  fetchTree: () => Promise<boolean>;
  moveCollection: (
    node: LibraryNode,
    parentId: string | null,
  ) => Promise<MoveResult>;
  placeCollection: (node: LibraryNode, parentId: string | null, placement: Placement, version?: number) => Promise<MoveResult>;
  resetOrder: (parentId: string | null, version?: number) => Promise<MoveResult>;
};

let requestVersion = 0;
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
  fetchTree: async () => {
    const account = libraryAccountKey();
    if (!account) return false;
    const epoch = get().accountEpoch;
    const version = ++requestVersion;
    const isCurrent = () =>
      account === libraryAccountKey() &&
      epoch === get().accountEpoch &&
      version === requestVersion;
    set({ isLoading: true, error: null });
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
      if (isCurrent())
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
  moveCollection: async (node, parentId) => {
    const account = libraryAccountKey();
    const epoch = get().accountEpoch;
    const isCurrent = () =>
      account === libraryAccountKey() && epoch === get().accountEpoch;
    if (!account || get().isMoving)
      return {
        success: false,
        message: "A collection move is already in progress.",
      };
    set({ isMoving: true });
    try {
      const response = await customFetch<{
        message?: string;
        collection?: LibraryNode;
      }>(
        `/collections/${node._id}/parent`,
        "PATCH",
        JSON.stringify({
          parent_id: parentId,
          version: node.hierarchy_version,
        }),
        { "Content-Type": "application/json" },
      );
      if (!isCurrent())
        return {
          success: false,
          message: "Account changed. Reload the library.",
        };
      if (response.status >= 400) {
        await get().fetchTree();
        return {
          success: false,
          message: response.data?.message || "Could not move collection.",
        };
      }
      // A confirmed move stays successful if its subsequent read fails.
      const refreshed = await get().fetchTree();
      if (!isCurrent())
        return {
          success: false,
          message: "Account changed. Reload the library.",
        };
      return {
        success: true,
        refreshFailed: !refreshed,
        message: refreshed
          ? "Collection moved."
          : "Collection moved; reload to refresh the library.",
      };
    } catch {
      return {
        success: false,
        message:
          "Move outcome could not be confirmed. Reload the tree before retrying.",
      };
    } finally {
      if (isCurrent()) set({ isMoving: false });
    }
  },
  placeCollection: (node, parentId, placement, version) => saveLayout(
    `/collections/${node._id}/placement`,
    { parent_id: parentId, placement, layout_version: version ?? get().layoutVersion },
  ),
  resetOrder: (parentId, version) => saveLayout("/collections/order", {
    parent_id: parentId, mode: "alphabetical", layout_version: version ?? get().layoutVersion,
  }),
}));

async function saveLayout(path: string, payload: object): Promise<MoveResult> {
  const initial = useLibraryStore.getState();
  const account = libraryAccountKey();
  const current = () => account === libraryAccountKey() && initial.accountEpoch === useLibraryStore.getState().accountEpoch;
  if (!account || initial.isMoving || initial.isLoading || initial.error || initial.placementUncertain || !initial.supportsOrdering)
    return { success: false, message: "Reload the collection tree before organizing collections." };
  useLibraryStore.setState({ isMoving: true });
  try {
    const response = await customFetch<{ message?: string; layout_version?: number }>(path, "PATCH", JSON.stringify(payload), { "Content-Type": "application/json" });
    if (!current()) return { success: false, message: "Account changed. Reload the library." };
    if (response.status >= 500 || (response.status < 400 && !Number.isSafeInteger(response.data?.layout_version))) {
      useLibraryStore.setState({ placementUncertain: true });
      return { success: false, message: "Move result is uncertain. Reload the tree and review before retrying." };
    }
    const refreshed = await useLibraryStore.getState().fetchTree();
    if (!current()) return { success: false, message: "Account changed. Reload the library." };
    if (response.status >= 400) return { success: false, message: response.data?.message || "Collection order changed. Reload and try again." };
    return { success: true, refreshFailed: !refreshed, message: refreshed ? response.data?.message || "Collection order saved." : "Saved; reload to refresh collection order." };
  } catch {
    if (current()) useLibraryStore.setState({ placementUncertain: true });
    return { success: false, message: "Move result is uncertain. Reload the tree and review before retrying." };
  } finally {
    if (current()) useLibraryStore.setState({ isMoving: false });
  }
}

useUserStore.subscribe((state, previous) => {
  const key = (user: typeof state.activeUser) =>
    user
      ? `${String(user.role)}:${String(user._id)}:${String(user.parent_user_id ?? "")}`
      : null;
  if (key(state.activeUser) !== key(previous.activeUser)) {
    requestVersion++;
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
