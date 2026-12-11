import { create } from "zustand";
import customFetch from "../lib/custom_fetch";
import { schematicMembershipWrites } from "../lib/schematicMembershipWrites";
import { useUserStore } from "./user_store";
import { useSchematicPersonalStore, capturePersonalRead, personalReadCurrent, personalReadScopeCurrent } from "./schematic_personal_store";

export type SchematicView = "library" | "favorites" | "frequently-used";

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
  project_id?: string | null;
  __v?: number;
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
  is_favorite?: boolean;
  favorited_at?: string | null;
  retrieval_count?: number;
  last_retrieved_at?: string | null;
  personal_revision?: number;
};

type SchematicsState = {
  projectScope: string | undefined;
  flat: boolean;
  setContext: (view: SchematicView, projectScope?: string, flat?: boolean) => void;
  view: SchematicView;
  active: boolean;
  setView: (view: SchematicView) => void;
  schematics: Schematic[];
  searchTerm: string;
  selectedTags: string[];
  selectedCollectionIds: string[];
  isLoading: boolean;
  error: string | null;
  currentPage: number;
  pageSize: number;
  totalCount: number;
  fetchSchematics: (page?: number, preserveOrder?: boolean, options?: { background?: boolean; canInstall?: () => boolean }) => Promise<boolean>;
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
        | "description"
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
  page?: number;
};

let latestSchematicRequest = 0;
let personalRefetch = false;
let refreshScheduled = false;
let requestedPage = 1;
function queuePersonalRefetch() {
  if (refreshScheduled) return;
  refreshScheduled = true;
  queueMicrotask(() => {
    refreshScheduled = false;
    if (!personalRefetch || useSchematicPersonalStore.getState().pending.size || !useSchematicsStore.getState().active) return;
    personalRefetch = false;
    void useSchematicsStore.getState().fetchSchematics(requestedPage);
  });
}

export const useSchematicsStore = create<SchematicsState>((set, get) => ({
  projectScope: undefined,
  flat: false,
  setContext: (view, projectScope, flat = false) => {
    const scopeChanged = projectScope !== get().projectScope || flat !== get().flat;
    if (scopeChanged || view !== get().view) {
      latestSchematicRequest++;
      set({
        view, projectScope, flat, schematics: [], totalCount: 0, currentPage: 1,
        ...(scopeChanged ? { searchTerm: "", selectedTags: [], selectedCollectionIds: [] } : {}),
      });
    }
    set({ active: true });
  },
  view: "library",
  active: false,
  setView: (view) => {
    get().setContext(view);
  },
  schematics: [],
  searchTerm: "",
  selectedTags: [],
  selectedCollectionIds: [],
  isLoading: true,
  error: null,
  currentPage: 1,
  pageSize: 100,
  totalCount: 0,
  fetchSchematics: async (page, preserveOrder = false, options) => {
    const actor = useUserStore.getState().activeUser;
    if (schematicMembershipWrites.pending) await schematicMembershipWrites.wait();
    if (actor !== useUserStore.getState().activeUser) return false;
    const membershipRevision = schematicMembershipWrites.revision;
    const personalRead = capturePersonalRead();
    personalRefetch = false;
    const requestId = ++latestSchematicRequest;
    const current = () => {
      if (options?.canInstall && !options.canInstall()) return false;
      if (requestId !== latestSchematicRequest || membershipRevision !== schematicMembershipWrites.revision) return false;
      if (personalReadCurrent(personalRead)) return true;
      if (personalReadScopeCurrent(personalRead)) { personalRefetch = true; queuePersonalRefetch(); }
      return false;
    };
    const {
      searchTerm,
      selectedTags,
      selectedCollectionIds,
      pageSize,
      currentPage,
      view,
      projectScope,
      flat,
    } = get();
    let targetPage = page ?? currentPage;
    requestedPage = targetPage;
    const retained = preserveOrder && view === "frequently-used" ? get().schematics : null;
    const previousCount = get().totalCount;

    if (!options?.background) set({ isLoading: true, error: null });

    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        pageSize: String(pageSize),
      });
      if (view !== "library") params.set("view", view);
      if (projectScope !== undefined) params.set("project", projectScope);
      if (retained?.length) {
        params.set("ids", retained.map((item) => item._id).join(","));
        params.set("page", "1");
      }

      if (searchTerm.trim()) {
        params.set("search", searchTerm.trim());
      }

      if (selectedTags.length > 0) {
        params.set("tag_ids", selectedTags.join(","));
      }

      if (!flat && selectedCollectionIds.length > 0) {
        params.set("collections", selectedCollectionIds.join(","));
      }

      let response = await customFetch<SchematicsPageResponse>(
        `/schematics?${params.toString()}`,
        "GET",
      );

      if (!current()) return false;
      if (!retained?.length && response.data?.page !== undefined) targetPage = response.data.page;

      const lastPage = Math.max(
        1,
        Math.ceil((response.data?.totalCount ?? 0) / pageSize),
      );
      if (!retained?.length && response.status < 400 && targetPage > lastPage) {
        targetPage = lastPage;
        params.set("page", String(targetPage));
        response = await customFetch<SchematicsPageResponse>(
          `/schematics?${params.toString()}`,
          "GET",
        );
        if (!current()) return false;
      }

      if (response.status >= 400) {
        if (options?.background) return false;
        set({
          schematics: [],
          isLoading: false,
          error: "Failed to load schematics. Please try again.",
        });
        return false;
      }

      let fetchedSchematics = Array.isArray(response.data?.schematics)
        ? response.data.schematics
        : [];
      if (retained?.length) {
        const matching = new Map(fetchedSchematics.map((item) => [item._id, item]));
        fetchedSchematics = retained.flatMap((item) => matching.has(item._id) ? [matching.get(item._id)!] : []);
        if (!fetchedSchematics.length) return await get().fetchSchematics(targetPage);
      }
      useSchematicPersonalStore.getState().merge(fetchedSchematics, true);
      requestedPage = targetPage;

      set({
        schematics: fetchedSchematics,
        totalCount: retained?.length ? Math.max(fetchedSchematics.length, previousCount - retained.length + fetchedSchematics.length) : response.data?.totalCount ?? 0,
        currentPage: targetPage,
        isLoading: false,
        error: null,
      });
      return true;
    } catch {
      if (!current() || options?.background) return false;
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

useSchematicPersonalStore.subscribe((state, previous) => {
  if (state.scope !== previous.scope) {
    latestSchematicRequest++; personalRefetch = false;
    useSchematicsStore.setState({ schematics: [], totalCount: 0, currentPage: 1, searchTerm: "", selectedTags: [], selectedCollectionIds: [], isLoading: false, error: null });
    return;
  }
  const listing = useSchematicsStore.getState();
  if (state.unavailable !== previous.unavailable) {
    for (const id of state.unavailable) if (listing.schematics.some((item) => item._id === id)) useSchematicsStore.getState().removeSchematicLocal(id);
  }
  if (state.favoriteVersion !== previous.favoriteVersion && listing.view === "favorites") {
    if (state.lastFavorite && !state.lastFavorite.favorite && listing.schematics.some((item) => item._id === state.lastFavorite!.id)) listing.removeSchematicLocal(state.lastFavorite.id);
    if (listing.active) personalRefetch = true;
  }
  if (!state.pending.size) queuePersonalRefetch();
});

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
