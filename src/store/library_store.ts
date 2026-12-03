import { create } from "zustand";
import customFetch from "../lib/custom_fetch";
import { useUserStore } from "./user_store";
import {
  parseLibraryTree,
  type LibraryNode,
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
  fetchTree: () => Promise<boolean>;
  moveCollection: (
    node: LibraryNode,
    parentId: string | null,
  ) => Promise<MoveResult>;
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
      set({
        nodes: tree.collections,
        studioId: tree.studio_id,
        hasLoaded: true,
        isLoading: false,
        error: null,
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
}));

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
      accountEpoch: state.accountEpoch + 1,
    }));
  }
});
