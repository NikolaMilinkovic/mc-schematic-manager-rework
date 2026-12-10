import { create } from "zustand";
import customFetch from "../lib/custom_fetch";
import { schematicMembershipWrites } from "../lib/schematicMembershipWrites";
import { useUserStore } from "./user_store";
import type { Schematic } from "./schematic_store";
import { useSchematicPersonalStore, capturePersonalRead, personalReadCurrent, personalReadScopeCurrent } from "./schematic_personal_store";

export interface CollectionImage {
  publicId: string;
  url: string;
}

export interface CollectionBlurHash {
  hash?: string;
  width?: number;
  height?: number;
}

export interface Collection {
  _id: string;
  name: string;
  tags: string[];
  tag_ids: string[];
  created_at?: string;
  last_updated?: string;
  schematicCount: number;
  image: CollectionImage;
  blur_hash?: CollectionBlurHash;
}

export interface CollectionDetail extends Collection {
  schematics: Schematic[];
}

export interface CollectionOption {
  collection_id: string;
  collection_name: string;
}

function normalizeCollectionOption(input: unknown): CollectionOption | null {
  if (!input || typeof input !== "object") {
    return null;
  }

  const record = input as Record<string, unknown>;
  const rawId = record.collection_id ?? record._id ?? record.id;

  if (rawId === null || rawId === undefined) {
    return null;
  }

  const collection_id = String(rawId).trim();
  if (!collection_id) {
    return null;
  }

  const rawName = record.collection_name ?? record.name ?? record.label;
  const collection_name =
    typeof rawName === "string" && rawName.trim()
      ? rawName.trim()
      : `Collection ${collection_id}`;

  return {
    collection_id,
    collection_name,
  };
}

type CollectionsResponse = {
  collections?: Collection[];
  totalCount?: number;
  page?: number;
  pageSize?: number;
  message?: string;
};

type CollectionResponse = {
  code?: string;
  collection?: CollectionDetail;
  message?: string;
  totalCount?: number;
  page?: number;
  pageSize?: number;
};

type CreateCollectionResponse = {
  code?: string;
  collection?: Collection;
  message?: string;
};

type CollectionOptionsResponse = {
  collections?: CollectionOption[];
};

export type PickerSchematic = Schematic & { isInCollection: boolean };

type AvailableSchematicsResponse = {
  schematics?: PickerSchematic[];
  totalCount?: number;
  page?: number;
  pageSize?: number;
  message?: string;
};

type ActionResult<TData = void> = {
  code?: string;
  success: boolean;
  message: string;
  data?: TData;
};

interface CollectionsState {
  collections: Collection[];
  activeCollection: CollectionDetail | null;
  collectionOptions: CollectionOption[];
  collectionOptionsError: string | null;
  activeCollectionSearchTerm: string;
  activeCollectionPage: number;
  activeCollectionPageSize: number;
  activeCollectionTotalCount: number;
  collectionsPage: number;
  collectionsSearchTerm: string;
  collectionsPageSize: number;
  collectionsTotalCount: number;
  isLoading: boolean;
  isDetailLoading: boolean;
  isSubmitting: boolean;
  error: string | null;
  detailError: string | null;
  fetchCollections: (options?: {
    page?: number;
    pageSize?: number;
    search?: string;
  }) => Promise<boolean>;
  fetchCollectionOptions: () => Promise<CollectionOption[]>;
  fetchSchematicsForSelection: (options: {
    collectionId: string;
    signal?: AbortSignal;
    page?: number;
    pageSize?: number;
    search?: string;
  }) => Promise<{
    schematics: PickerSchematic[];
    totalCount: number;
    page: number;
    pageSize: number;
  } | null>;
  updateCollectionMembership: (payload: {
    collectionId: string;
    addedSchematicIds: string[];
    removedSchematicIds: string[];
    skipRefresh?: boolean;
  }) => Promise<
    ActionResult & {
      invalidAddedSchematicIds?: string[];
      refreshWarning?: boolean;
    }
  >;
  fetchCollection: (
    collectionId: string,
    options?: { page?: number; pageSize?: number; search?: string; background?: boolean; canInstall?: () => boolean },
  ) => Promise<CollectionDetail | null>;
  setActiveCollectionSearchTerm: (term: string) => void;
  setActiveCollectionPage: (page: number) => void;
  resetActiveCollectionQuery: () => void;
  setCollectionsPage: (page: number) => void;
  updateCollection: (
    collectionId: string,
    payload: FormData,
    options?: { refresh?: boolean },
  ) => Promise<ActionResult<CollectionDetail>>;
  createCollection: (payload: FormData) => Promise<ActionResult<Collection>>;
  setCollections: (collections: Collection[]) => void;
  removeCollectionLocal: (collectionId: string) => void;
  removeCollection: (collectionId: string) => Promise<ActionResult>;
  removeSchematicFromActiveCollection: (schematicId: string) => Promise<void>;
  refreshCollectionsAfterWrite: (collectionId?: string) => Promise<{
    success: boolean;
    collection: CollectionDetail | null;
  }>;
  clearActiveCollection: (collectionId?: string) => void;
}

function getMessage(
  fallbackMessage: string,
  data?: { message?: string },
): string {
  return data?.message?.trim() || fallbackMessage;
}

function toCollectionSummary(collection: Collection): Collection {
  if (
    !Number.isSafeInteger(collection.schematicCount) ||
    collection.schematicCount < 0
  ) {
    throw new Error(
      "Collection count missing or invalid. Update the API and reload.",
    );
  }
  return {
    _id: collection._id,
    name: collection.name,
    tags: collection.tags,
    tag_ids: collection.tag_ids,
    schematicCount: collection.schematicCount,
    image: collection.image,
    blur_hash: collection.blur_hash,
  };
}

function updateExistingCollection(
  collections: Collection[],
  collection: Collection,
): Collection[] {
  const existingIndex = collections.findIndex(
    (item) => item._id === collection._id,
  );

  if (existingIndex === -1) {
    return collections;
  }

  return collections.map((item, index) =>
    index === existingIndex ? collection : item,
  );
}

let latestCollectionFetchRequestId = 0;
let latestCollectionsFetchRequestId = 0;
let latestOptionsRequestId = 0;
let collectionAccountEpoch = 0;
let requestedCollectionId: string | null = null;
let loadedCollectionQuery: string | null = null;
let personalDetailRefetch = false;
let personalDetailScheduled = false;
let pendingPersonalDetail: { collectionId: string; page: number; pageSize: number; search: string } | null = null;
function queuePersonalDetail() {
  if (personalDetailScheduled) return;
  personalDetailScheduled = true;
  queueMicrotask(() => {
    personalDetailScheduled = false;
    const query = pendingPersonalDetail;
    if (!personalDetailRefetch || !query || requestedCollectionId !== query.collectionId || useSchematicPersonalStore.getState().pending.size) return;
    personalDetailRefetch = false;
    void useCollectionsStore.getState().fetchCollection(query.collectionId, query);
  });
}

function invalidateCollectionReads(collectionId?: string) {
  latestCollectionsFetchRequestId++;
  const affectsDetail = Boolean(
    collectionId && requestedCollectionId === collectionId,
  );
  if (affectsDetail) latestCollectionFetchRequestId++;
  return affectsDetail;
}

export const useCollectionsStore = create<CollectionsState>((set, get) => ({
  collections: [],
  activeCollection: null,
  collectionOptions: [],
  collectionOptionsError: null,
  activeCollectionSearchTerm: "",
  activeCollectionPage: 1,
  activeCollectionPageSize: 100,
  activeCollectionTotalCount: 0,
  collectionsPage: 1,
  collectionsSearchTerm: "",
  collectionsPageSize: 100,
  collectionsTotalCount: 0,
  isLoading: true,
  isDetailLoading: false,
  isSubmitting: false,
  error: null,
  detailError: null,

  fetchCollections: async (options) => {
    const requestId = ++latestCollectionsFetchRequestId;
    const { collectionsPage, collectionsPageSize, collectionsSearchTerm } =
      get();
    const targetPage = options?.page ?? collectionsPage;
    const targetPageSize = options?.pageSize ?? collectionsPageSize;
    const targetSearch = options?.search?.trim() ?? collectionsSearchTerm;

    set({ isLoading: true, error: null, collectionsSearchTerm: targetSearch });

    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        pageSize: String(targetPageSize),
      });

      if (targetSearch) {
        params.set("search", targetSearch);
      }

      const response = await customFetch<CollectionsResponse>(
        `/get-collections?${params.toString()}`,
        "GET",
      );

      if (requestId !== latestCollectionsFetchRequestId) return false;

      if (response.status >= 400) {
        set({
          isLoading: false,
          error: getMessage(
            "Failed to load collections. Please try again.",
            response.data,
          ),
        });
        return false;
      }

      const collections = (response.data?.collections || []).map(
        toCollectionSummary,
      );
      set((state) => ({
        collections,
        collectionsPage: targetPage,
        collectionsTotalCount: response.data?.totalCount ?? 0,
        collectionsPageSize:
          response.data?.pageSize ?? state.collectionsPageSize,
        isLoading: false,
        error: null,
      }));
      return true;
    } catch (error) {
      if (requestId !== latestCollectionsFetchRequestId) return false;
      set({
        isLoading: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to load collections. Please try again.",
      });
      return false;
    }
  },

  fetchCollectionOptions: async () => {
    const requestId = ++latestOptionsRequestId;
    try {
      const response = await customFetch<CollectionOptionsResponse>(
        "/get-collections-list",
        "GET",
      );

      if (requestId !== latestOptionsRequestId) return [];

      if (response.status >= 400 || !Array.isArray(response.data?.collections)) { set({ collectionOptionsError: "Could not load collection options." }); return []; }
      const collectionOptions = Array.isArray(response.data?.collections)
        ? response.data.collections
            .map((option) => normalizeCollectionOption(option))
            .filter((option): option is CollectionOption => Boolean(option))
        : [];

      set({ collectionOptions, collectionOptionsError: null });
      return collectionOptions;
    } catch {
      if (requestId !== latestOptionsRequestId) return [];
      set({ collectionOptionsError: "Could not load collection options." });
      return [];
    }
  },

  fetchSchematicsForSelection: async (options) => {
    const epoch = collectionAccountEpoch;
    const targetPage = options?.page ?? 1;
    const targetPageSize = options?.pageSize ?? 100;
    const targetSearch = options?.search?.trim() ?? "";

    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        pageSize: String(targetPageSize),
        membershipCollectionId: options.collectionId,
      });

      if (targetSearch) {
        params.set("search", targetSearch);
      }

      const response = await customFetch<AvailableSchematicsResponse>(
        `/schematics?${params.toString()}`,
        "GET",
        undefined,
        {},
        options.signal,
      );

      if (
        epoch !== collectionAccountEpoch ||
        response.status >= 400 ||
        !Array.isArray(response.data?.schematics) ||
        response.data.schematics.some(
          (item) => typeof item.isInCollection !== "boolean",
        )
      ) {
        return null;
      }

      return {
        schematics: Array.isArray(response.data?.schematics)
          ? response.data.schematics
          : [],
        totalCount: response.data?.totalCount ?? 0,
        page: response.data?.page ?? targetPage,
        pageSize: response.data?.pageSize ?? targetPageSize,
      };
    } catch {
      return null;
    }
  },

  updateCollectionMembership: async ({
    collectionId,
    addedSchematicIds,
    removedSchematicIds,
    skipRefresh,
  }) => {
    const epoch = collectionAccountEpoch;
    set({ isSubmitting: true });

    try {
      const response = await customFetch<{
        message?: string;
        invalidAddedSchematicIds?: string[];
      }>(
        `/add-schematics-to-collection/${collectionId}`,
        "POST",
        JSON.stringify({ addedSchematicIds, removedSchematicIds }),
        {
          "Content-Type": "application/json",
        },
      );

      if (epoch !== collectionAccountEpoch)
        return {
          success: false,
          message: "Account changed. Reload the library.",
        };
      if (![200, 201].includes(response.status)) {
        const message = getMessage(
          "Failed to update collection schematics.",
          response.data,
        );
        set({ isSubmitting: false });
        return {
          success: false,
          message,
          invalidAddedSchematicIds: Array.isArray(
            response.data?.invalidAddedSchematicIds,
          )
            ? response.data.invalidAddedSchematicIds.filter(
                (id) => typeof id === "string",
              )
            : undefined,
        };
      }

      const refreshed = skipRefresh ? { success: true } : await get().refreshCollectionsAfterWrite(collectionId);
      if (epoch !== collectionAccountEpoch)
        return {
          success: false,
          message: "Account changed. Reload the library.",
        };
      set({ isSubmitting: false });
      return {
        success: true,
        refreshWarning: !refreshed.success,
        message: refreshed.success
          ? getMessage(
              "Collection schematics updated successfully.",
              response.data,
            )
          : "Saved; reload to refresh the collection.",
      };
    } catch {
      if (epoch !== collectionAccountEpoch)
        return {
          success: false,
          message: "Account changed. Reload the library.",
        };
      set({ isSubmitting: false });
      return {
        success: false,
        message: "Failed to update collection schematics.",
      };
    }
  },

  fetchCollection: async (collectionId, options) => {
    const epoch = collectionAccountEpoch;
    if (schematicMembershipWrites.pending) await schematicMembershipWrites.wait();
    if (epoch !== collectionAccountEpoch) return null;
    const membershipRevision = schematicMembershipWrites.revision;
    const personalRead = capturePersonalRead();
    personalDetailRefetch = false;
    const requestId = ++latestCollectionFetchRequestId;
    const current = () => {
      if (options?.canInstall && !options.canInstall()) return false;
      if (requestId !== latestCollectionFetchRequestId || membershipRevision !== schematicMembershipWrites.revision) return false;
      if (personalReadCurrent(personalRead)) return true;
      if (personalReadScopeCurrent(personalRead)) { personalDetailRefetch = true; queuePersonalDetail(); }
      return false;
    };
    requestedCollectionId = collectionId;

    const {
      activeCollectionPage,
      activeCollectionPageSize,
      activeCollectionSearchTerm,
    } = get();
    let targetPage = options?.page ?? activeCollectionPage;
    const targetPageSize = options?.pageSize ?? activeCollectionPageSize;
    const targetSearch = options?.search ?? activeCollectionSearchTerm;
    pendingPersonalDetail = { collectionId, page: targetPage, pageSize: targetPageSize, search: targetSearch };

    const queryKey = (page: number) =>
      JSON.stringify([collectionId, page, targetPageSize, targetSearch.trim()]);
    if (!options?.background) set((state) => ({
      isDetailLoading: true,
      detailError: null,
      activeCollectionSearchTerm: targetSearch,
      ...(state.activeCollection?._id !== collectionId
        ? { activeCollection: null, activeCollectionTotalCount: 0 }
        : loadedCollectionQuery !== queryKey(targetPage)
          ? { activeCollection: { ...state.activeCollection, schematics: [] } }
          : {}),
    }));

    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        pageSize: String(targetPageSize),
      });

      if (targetSearch.trim()) {
        params.set("search", targetSearch.trim());
      }

      let response = await customFetch<CollectionResponse>(
        `/get-collection/${collectionId}?${params.toString()}`,
        "GET",
      );

      if (!current()) {
        return null;
      }

      if (response.status >= 400 || !response.data?.collection) {
        if (options?.background) return null;
        set({
          isDetailLoading: false,
          detailError: getMessage(
            "Failed to load collection. Please try again.",
            response.data,
          ),
        });
        return null;
      }

      const lastPage = Math.max(
        1,
        Math.ceil((response.data.totalCount ?? 0) / targetPageSize),
      );
      if (targetPage > lastPage) {
        targetPage = lastPage;
        params.set("page", String(targetPage));
        response = await customFetch<CollectionResponse>(
          `/get-collection/${collectionId}?${params.toString()}`,
          "GET",
        );
        if (!current()) return null;
        if (response.status >= 400 || !response.data?.collection) {
          set({
            isDetailLoading: false,
            detailError: "Saved; reload to refresh the collection.",
          });
          return null;
        }
      }
      const collection = response.data.collection;
      const summary = toCollectionSummary(collection);
      const totalCount = response.data.totalCount;
      if (
        !Array.isArray(collection.schematics) ||
        typeof totalCount !== "number" ||
        !Number.isSafeInteger(totalCount) ||
        totalCount < 0
      ) {
        throw new Error("Invalid collection page. Reload to try again.");
      }

      loadedCollectionQuery = queryKey(targetPage);
      useSchematicPersonalStore.getState().merge(collection.schematics, true);
      set((state) => ({
        activeCollectionPage: targetPage,
        activeCollection: collection,
        activeCollectionTotalCount: totalCount,
        activeCollectionPageSize:
          response.data?.pageSize ?? state.activeCollectionPageSize,
        collections: updateExistingCollection(state.collections, summary),
        isDetailLoading: false,
        detailError: null,
      }));

      return collection;
    } catch (error) {
      if (!current() || options?.background) {
        return null;
      }

      set({
        isDetailLoading: false,
        detailError:
          error instanceof Error
            ? error.message
            : "Failed to load collection. Please try again.",
      });
      return null;
    }
  },

  setActiveCollectionSearchTerm: (term) => {
    set({ activeCollectionSearchTerm: term, activeCollectionPage: 1 });
  },

  setActiveCollectionPage: (page) => {
    const safePage = Number.isFinite(page) ? Math.max(1, Math.floor(page)) : 1;
    set({ activeCollectionPage: safePage });
  },

  resetActiveCollectionQuery: () => {
    set({
      activeCollectionSearchTerm: "",
      activeCollectionPage: 1,
      activeCollectionTotalCount: 0,
    });
  },

  setCollectionsPage: (page) => {
    const safePage = Number.isFinite(page) ? Math.max(1, Math.floor(page)) : 1;
    set({ collectionsPage: safePage });
  },

  updateCollection: async (collectionId, payload, options) => {
    const epoch = collectionAccountEpoch;
    set({ isSubmitting: true, detailError: null });

    try {
      const response = await customFetch<CollectionResponse>(
        `/update-collection/${collectionId}`,
        "POST",
        payload,
      );

      if (epoch !== collectionAccountEpoch)
        return {
          success: false,
          message: "Account changed. Reload the library.",
        };
      if (![200, 201, 304].includes(response.status)) {
        const message = getMessage(
          "Failed to update collection.",
          response.data,
        );
        set({ isSubmitting: false, ...(requestedCollectionId === collectionId ? { detailError: message } : {}) });
        return { success: false, message, code: response.data?.code };
      }

      const refreshed = options?.refresh === false ? { success: true, collection: null } : await get().refreshCollectionsAfterWrite(collectionId);
      if (epoch !== collectionAccountEpoch)
        return {
          success: false,
          message: "Account changed. Reload the library.",
        };
      set({ isSubmitting: false });

      return {
        success: true,
        message: refreshed.success
          ? getMessage("Collection updated successfully.", response.data)
          : "Saved; reload to refresh the collection.",
        data: refreshed.collection ?? undefined,
      };
    } catch {
      if (epoch !== collectionAccountEpoch)
        return {
          success: false,
          message: "Account changed. Reload the library.",
        };
      const message = "Failed to update collection.";
      set({ isSubmitting: false, ...(requestedCollectionId === collectionId ? { detailError: message } : {}) });
      return { success: false, message };
    }
  },

  createCollection: async (payload) => {
    const epoch = collectionAccountEpoch;
    set({ isSubmitting: true, error: null });

    try {
      const response = await customFetch<CreateCollectionResponse>(
        "/add-new-collection",
        "POST",
        payload,
      );

      if (epoch !== collectionAccountEpoch)
        return {
          success: false,
          message: "Account changed. Reload the library.",
        };
      if (![200, 201].includes(response.status)) {
        const message = getMessage(
          "Failed to add collection. Please try again.",
          response.data,
        );
        set({ isSubmitting: false, error: message });
        return { success: false, message, code: response.data?.code };
      }

      invalidateCollectionReads();
      await get().fetchCollections();
      if (epoch !== collectionAccountEpoch)
        return {
          success: false,
          message: "Account changed. Reload the library.",
        };
      set({ isSubmitting: false });

      return {
        success: true,
        message: get().error
          ? "Saved; reload to refresh collections."
          : getMessage("Collection added successfully.", response.data),
        data: response.data?.collection,
      };
    } catch {
      if (epoch !== collectionAccountEpoch)
        return {
          success: false,
          message: "Account changed. Reload the library.",
        };
      const message = "Failed to add collection. Please try again.";
      set({ isSubmitting: false, error: message });
      return { success: false, message };
    }
  },

  setCollections: (collections) => {
    set({ collections: collections.map(toCollectionSummary) });
  },

  removeCollectionLocal: (collectionId) => {
    const affectsDetail = invalidateCollectionReads(collectionId);
    set({
      isLoading: false,
      ...(affectsDetail ? { isDetailLoading: false } : {}),
    });
    set((state) => ({
      collections: state.collections.filter(
        (collection) => collection._id !== collectionId,
      ),
      activeCollection:
        state.activeCollection?._id === collectionId
          ? null
          : state.activeCollection,
    }));
  },

  removeCollection: async (collectionId) => {
    const epoch = collectionAccountEpoch;
    set({ isSubmitting: true });

    try {
      const response = await customFetch<{ message?: string }>(
        `/remove-collection/${collectionId}`,
        "POST",
      );

      if (epoch !== collectionAccountEpoch)
        return {
          success: false,
          message: "Account changed. Reload the library.",
        };
      if (response.status !== 200) {
        const message = getMessage(
          "Failed to remove collection.",
          response.data,
        );
        set({ isSubmitting: false });
        return { success: false, message };
      }

      get().removeCollectionLocal(collectionId);
      set({ isSubmitting: false });
      return { success: true, message: getMessage("Collection removed successfully.", response.data) };
    } catch {
      if (epoch !== collectionAccountEpoch)
        return {
          success: false,
          message: "Account changed. Reload the library.",
        };
      set({ isSubmitting: false });
      return { success: false, message: "Failed to remove collection." };
    }
  },

  refreshCollectionsAfterWrite: async (collectionId) => {
    const targetId = collectionId ?? requestedCollectionId ?? undefined;
    const affectsDetail = invalidateCollectionReads(targetId);
    set({
      isLoading: false,
      ...(affectsDetail ? { isDetailLoading: false } : {}),
    });
    // A write finishing after navigation must not replace the new route's detail.
    const refreshDetail = Boolean(
      targetId && requestedCollectionId === targetId,
    );
    const reads = [
      get().fetchCollections(),
      refreshDetail ? get().fetchCollection(targetId!) : Promise.resolve(null),
    ] as const;
    const detailRequestId = latestCollectionFetchRequestId;
    const listRequestId = latestCollectionsFetchRequestId;
    const [listRefreshed, collection] = await Promise.all(reads);
    const success = listRefreshed && (!refreshDetail || Boolean(collection));
    if (
      !success &&
      refreshDetail &&
      detailRequestId === latestCollectionFetchRequestId &&
      listRequestId === latestCollectionsFetchRequestId
    ) {
      set({ detailError: "Saved; reload to refresh the collection." });
    }
    return { success, collection };
  },

  removeSchematicFromActiveCollection: async () => {
    await get().refreshCollectionsAfterWrite();
  },

  clearActiveCollection: (collectionId) => {
    if (collectionId && requestedCollectionId !== collectionId) return;
    latestCollectionFetchRequestId++;
    requestedCollectionId = null;
    loadedCollectionQuery = null;
    set({
      activeCollection: null,
      activeCollectionSearchTerm: "",
      activeCollectionPage: 1,
      activeCollectionTotalCount: 0,
      detailError: null,
      isDetailLoading: false,
    });
  },
}));

useSchematicPersonalStore.subscribe((state, previous) => {
  if (state.unavailable !== previous.unavailable && state.unavailable.length) {
    useCollectionsStore.setState((listing) => {
      const collection = listing.activeCollection;
      if (!collection) return {};
      const schematics = collection.schematics.filter((item) => !state.unavailable.includes(item._id));
      return { activeCollection: { ...collection, schematics }, activeCollectionTotalCount: Math.max(0, listing.activeCollectionTotalCount - collection.schematics.length + schematics.length) };
    });
  }
  if (state.scope !== previous.scope) {
    personalDetailRefetch = false;
    useCollectionsStore.getState().clearActiveCollection();
  } else if (!state.pending.size) queuePersonalDetail();
});

useUserStore.subscribe((state, previous) => {
  const key = (user: typeof state.activeUser) =>
    user
      ? `${String(user.role)}:${String(user._id)}:${String(user.parent_user_id ?? "")}`
      : null;
  if (key(state.activeUser) !== key(previous.activeUser)) {
    collectionAccountEpoch++;
    latestCollectionsFetchRequestId++;
    latestOptionsRequestId++;
    useCollectionsStore.getState().clearActiveCollection();
    useCollectionsStore.setState({
      collections: [],
      collectionOptions: [],
  collectionOptionsError: null,
      collectionsPage: 1,
      collectionsSearchTerm: "",
      collectionsTotalCount: 0,
      isLoading: false,
      isSubmitting: false,
      error: null,
    });
  }
});
