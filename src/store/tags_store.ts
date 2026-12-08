import { create } from "zustand";
import customFetch from "../lib/custom_fetch";
import { useUserStore } from "./user_store";
import { useSchematicsStore } from "./schematic_store";
import { useCollectionsStore } from "./collections_store";

export type StudioTag = { _id: string; name: string; version: number };
type TagResponse = {
  tags?: StudioTag[];
  canManage?: boolean;
  message?: string;
};
type TagResult = { success: boolean; message: string; refreshFailed?: boolean };
type TagsState = {
  tags: StudioTag[];
  canManage: boolean;
  isLoading: boolean;
  hasLoaded: boolean;
  error: string | null;
  fetchTags: () => Promise<boolean>;
  createTag: (name: string) => Promise<TagResult>;
  renameTag: (tag: StudioTag, name: string) => Promise<TagResult>;
  deleteTag: (tag: StudioTag) => Promise<TagResult>;
};

let requestVersion = 0;
let accountEpoch = 0;
function accountKey() {
  const user = useUserStore.getState().activeUser;
  return user ? `${String(user.role)}:${String(user._id)}` : null;
}

async function mutate(
  method: string,
  path: string,
  body: object,
): Promise<TagResult> {
  const account = accountKey();
  const epoch = accountEpoch;
  try {
    const response = await customFetch<{ message?: string }>(
      path,
      method,
      JSON.stringify(body),
      { "Content-Type": "application/json" },
    );
    if (account !== accountKey() || epoch !== accountEpoch)
      return {
        success: false,
        message: "Account changed. Reload tags before continuing.",
      };
    if (response.status >= 400)
      return {
        success: false,
        message: response.data?.message || "Could not save tag.",
      };
    const refreshed = await useTagsStore.getState().fetchTags();
    if (account !== accountKey() || epoch !== accountEpoch)
      return {
        success: false,
        message: "Account changed. Reload tags before continuing.",
      };
    void useSchematicsStore.getState().fetchSchematics(undefined, true);
    void useCollectionsStore.getState().fetchCollections();
    return {
      success: true,
      message: refreshed
        ? "Tag saved."
        : "Tag saved; reload to refresh the vocabulary.",
      refreshFailed: !refreshed,
    };
  } catch {
    return {
      success: false,
      message:
        "Save outcome could not be confirmed. Refresh tags before retrying.",
    };
  }
}

export const useTagsStore = create<TagsState>((set) => ({
  tags: [],
  canManage: false,
  isLoading: false,
  hasLoaded: false,
  error: null,
  fetchTags: async () => {
    const account = accountKey();
    if (!account) return false;
    const version = ++requestVersion;
    set({ isLoading: true, error: null });
    try {
      const response = await customFetch<TagResponse>("/tags", "GET");
      if (version !== requestVersion || account !== accountKey()) return false;
      if (response.status >= 400 || !Array.isArray(response.data?.tags))
        throw new Error(
          response.data?.message || "Could not load studio tags.",
        );
      set({
        tags: response.data.tags,
        canManage: Boolean(response.data.canManage),
        isLoading: false,
        hasLoaded: true,
        error: null,
      });
      return true;
    } catch (error) {
      if (version !== requestVersion || account !== accountKey()) return false;
      set({
        isLoading: false,
        error:
          error instanceof Error
            ? error.message
            : "Could not load studio tags.",
      });
      return false;
    }
  },
  createTag: (name) => mutate("POST", "/tags", { name }),
  renameTag: (tag, name) =>
    mutate("PATCH", `/tags/${tag._id}`, { name, version: tag.version }),
  deleteTag: (tag) =>
    mutate("DELETE", `/tags/${tag._id}`, { version: tag.version }),
}));

useUserStore.subscribe((state, previous) => {
  const key = (user: typeof state.activeUser) =>
    user ? `${String(user.role)}:${String(user._id)}` : null;
  if (key(state.activeUser) !== key(previous.activeUser)) {
    requestVersion++;
    accountEpoch++;
    useTagsStore.setState({
      tags: [],
      canManage: false,
      isLoading: false,
      hasLoaded: false,
      error: null,
    });
    useSchematicsStore.setState({ selectedTags: [] });
  }
});
