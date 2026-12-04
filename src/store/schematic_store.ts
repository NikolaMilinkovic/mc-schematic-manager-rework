import { create } from "zustand";
import customFetch from "../lib/custom_fetch";
import { useUserStore } from "./user_store";

export type SchematicImage = {
  key: string;
  url: string;
};

export type SchematicBlurHash = {
  hash?: string;
  width?: number;
  height?: number;
};

export type Schematic = {
  _id: string;
  name: string;
  description?: string;
  tags: string[];
  tag_ids: string[];
  created_at: string;
  original_file_name?: string;
  file?: unknown;
  fawe_string?: string;
  last_updated?: string;
  image?: SchematicImage;
  blur_hash?: SchematicBlurHash;
};

type SchematicsState = {
  schematics: Schematic[];
  searchTerm: string;
  selectedTags: string[];
  selectedCollectionIds: string[];
  isLoading: boolean;
  error: string | null;
  currentPage: number;
  pageSize: number;
  totalCount: number;
  fetchSchematics: (page?: number) => Promise<boolean>;
  setSearchTerm: (term: string) => void;
  setSelectedTags: (tags: string[]) => void;
  setSelectedCollectionIds: (collectionIds: string[]) => void;
  clearFilters: () => void;
  removeSchematicLocal: (schematicId: string) => void;
  updateSchematicLocal: (
    schematicId: string,
    updates: Partial<
      Pick<
        Schematic,
        | "name"
        | "tags"
        | "tag_ids"
        | "image"
        | "blur_hash"
        | "original_file_name"
        | "last_updated"
      >
    >,
  ) => void;
  setPage: (page: number) => void;
};

type SchematicsPageResponse = {
  schematics: Schematic[];
  totalCount: number;
};

let latestSchematicRequest = 0;

export const useSchematicsStore = create<SchematicsState>((set, get) => ({
  schematics: [],
  searchTerm: "",
  selectedTags: [],
  selectedCollectionIds: [],
  isLoading: true,
  error: null,
  currentPage: 1,
  pageSize: 100,
  totalCount: 0,
  fetchSchematics: async (page) => {
    const requestId = ++latestSchematicRequest;
    const {
      searchTerm,
      selectedTags,
      selectedCollectionIds,
      pageSize,
      currentPage,
    } = get();
    let targetPage = page ?? currentPage;

    set({ isLoading: true, error: null });

    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        pageSize: String(pageSize),
      });

      if (searchTerm.trim()) {
        params.set("search", searchTerm.trim());
      }

      if (selectedTags.length > 0) {
        params.set("tag_ids", selectedTags.join(","));
      }

      if (selectedCollectionIds.length > 0) {
        params.set("collections", selectedCollectionIds.join(","));
      }

      let response = await customFetch<SchematicsPageResponse>(
        `/schematics?${params.toString()}`,
        "GET",
      );

      if (requestId !== latestSchematicRequest) return false;

      const lastPage = Math.max(
        1,
        Math.ceil((response.data?.totalCount ?? 0) / pageSize),
      );
      if (response.status < 400 && targetPage > lastPage) {
        targetPage = lastPage;
        params.set("page", String(targetPage));
        response = await customFetch<SchematicsPageResponse>(
          `/schematics?${params.toString()}`,
          "GET",
        );
        if (requestId !== latestSchematicRequest) return false;
      }

      if (response.status >= 400) {
        set({
          schematics: [],
          isLoading: false,
          error: "Failed to load schematics. Please try again.",
        });
        return false;
      }

      const fetchedSchematics = Array.isArray(response.data?.schematics)
        ? response.data.schematics
        : [];

      set({
        schematics: fetchedSchematics,
        totalCount: response.data?.totalCount ?? 0,
        currentPage: targetPage,
        isLoading: false,
        error: null,
      });
      return true;
    } catch {
      if (requestId !== latestSchematicRequest) return false;
      set({
        schematics: [],
        isLoading: false,
        error: "Failed to load schematics. Please try again.",
      });
      return false;
    }
  },
  setSearchTerm: (term) => {
    set({ searchTerm: term });
    void get().fetchSchematics(1);
  },
  setSelectedTags: (tags) => {
    set({ selectedTags: tags });
    void get().fetchSchematics(1);
  },
  setSelectedCollectionIds: (collectionIds) => {
    set({ selectedCollectionIds: collectionIds });
    void get().fetchSchematics(1);
  },
  clearFilters: () => {
    set({ searchTerm: "", selectedTags: [], selectedCollectionIds: [] });
    void get().fetchSchematics(1);
  },
  removeSchematicLocal: (schematicId) => {
    const { schematics, totalCount } = get();
    set({
      schematics: schematics.filter((s) => s._id !== schematicId),
      totalCount: Math.max(0, totalCount - 1),
    });
  },
  updateSchematicLocal: (schematicId, updates) => {
    set((state) => ({
      schematics: state.schematics.map((schematic) =>
        schematic._id === schematicId
          ? { ...schematic, ...updates }
          : schematic,
      ),
    }));
  },
  setPage: (page) => {
    void get().fetchSchematics(page);
  },
}));

useUserStore.subscribe((state, previous) => {
  const key = (user: typeof state.activeUser) =>
    user
      ? `${String(user.role)}:${String(user._id)}:${String(user.parent_user_id ?? "")}`
      : null;
  if (key(state.activeUser) !== key(previous.activeUser)) {
    latestSchematicRequest++;
    useSchematicsStore.setState({
      schematics: [],
      searchTerm: "",
      selectedTags: [],
      selectedCollectionIds: [],
      currentPage: 1,
      totalCount: 0,
      isLoading: false,
      error: null,
    });
  }
});
