import { create } from "zustand";
import { getApiUrl, getAuthCredential } from "../lib/auth";
import { useUserStore } from "./user_store";
import { useLibraryStore } from "./library_store";

export type PersonalMetadata = {
  is_favorite: boolean;
  favorited_at: string | null;
  retrieval_count: number;
  last_retrieved_at: string | null;
  personal_revision: number;
};
export type PersonalSession = { scope: number; key: string; credential: string };
export type PersonalRead = { session: PersonalSession | null; scope: number; generation: number; pending: boolean };
type Capability = "idle" | "loading" | "supported" | "unavailable";
type State = {
  scope: number;
  capability: Capability;
  metadata: Record<string, PersonalMetadata>;
  pending: Set<string>;
  uncertain: Set<string>;
  generation: number;
  favoriteVersion: number;
  lastFavorite: { id: string; favorite: boolean } | null;
  workspaceBlocked: boolean;
  unavailable: string[];
  forget: (ids: string[]) => void;
  loadCapabilities: (retry?: boolean) => Promise<void>;
  merge: (rows: unknown[], reconcile?: boolean) => void;
  setFavorite: (id: string, favorite: boolean) => Promise<{ success: boolean; message?: string }>;
  refreshMetadata: (ids: string[]) => Promise<boolean>;
};
let identity: { key: string; credential: string } | null = null;
let capabilityRequest: Promise<void> | null = null;
const controllers = new Set<AbortController>();

function currentIdentity() {
  const { activeUser: user, sessionEpoch } = useUserStore.getState();
  const tree = useLibraryStore.getState();
  const credential = getAuthCredential();
  if (!user || !tree.studioId || !credential) return null;
  return { key: JSON.stringify([user.role, user._id, user.parent_user_id, tree.studioId, tree.accountEpoch, sessionEpoch]), credential };
}

export function syncPersonalScope(): PersonalSession | null {
  const next = currentIdentity();
  if (next?.key !== identity?.key || next?.credential !== identity?.credential) {
    identity = next;
    for (const controller of controllers) controller.abort();
    controllers.clear();
    capabilityRequest = null;
    useSchematicPersonalStore.setState((state) => ({
      scope: state.scope + 1, capability: "idle", metadata: {}, pending: new Set(), uncertain: new Set(),
      generation: 0, favoriteVersion: 0, lastFavorite: null, unavailable: [],
    }));
  }
  return next ? { ...next, scope: useSchematicPersonalStore.getState().scope } : null;
}

export function personalSessionCurrent(session: PersonalSession | null): boolean {
  const next = currentIdentity();
  return session !== null && session.scope === useSchematicPersonalStore.getState().scope &&
    session.key === next?.key && session.credential === next?.credential;
}

export function capturePersonalRead(): PersonalRead {
  const session = syncPersonalScope();
  const state = useSchematicPersonalStore.getState();
  return { session, scope: state.scope, generation: state.generation, pending: state.pending.size > 0 };
}

export function personalReadScopeCurrent(read: PersonalRead): boolean {
  return read.scope === useSchematicPersonalStore.getState().scope &&
    (read.session ? personalSessionCurrent(read.session) : currentIdentity() === null);
}

export function personalReadCurrent(read: PersonalRead): boolean {
  const state = useSchematicPersonalStore.getState();
  return personalReadScopeCurrent(read) && !read.pending && !state.pending.size && read.generation === state.generation;
}

export function personalAssetLocked(id: string): boolean {
  const state = useSchematicPersonalStore.getState();
  return state.pending.has(id) || state.uncertain.has(id);
}

export async function personalRequest<T>(session: PersonalSession, path: string, method = "GET", body?: object,
  options: { signal?: AbortSignal; timeoutMs?: number; responseType?: "text" } = {}) {
  if (!personalSessionCurrent(session)) throw new Error("Account changed.");
  const controller = new AbortController();
  controllers.add(controller);
  const abort = () => controller.abort();
  options.signal?.addEventListener("abort", abort, { once: true });
  if (options.signal?.aborted) controller.abort();
  const timeout = setTimeout(abort, options.timeoutMs ?? 20000);
  try {
    const response = await fetch(getApiUrl(path), {
      method, cache: "no-store", signal: controller.signal,
      headers: { authorization: session.credential, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = options.responseType === "text" ? await response.text() as T :
      response.headers.get("content-type")?.includes("application/json") ? await response.json() as T : undefined;
    return { status: response.status, data, headers: response.headers };
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", abort);
    controllers.delete(controller);
  }
}

export function parsePersonalMetadata(value: unknown): PersonalMetadata | null {
  if (!value || typeof value !== "object") return null;
  const row = value as PersonalMetadata;
  if (typeof row.is_favorite !== "boolean" || !Number.isSafeInteger(row.personal_revision) || row.personal_revision < 0 ||
      !Number.isSafeInteger(row.retrieval_count) || row.retrieval_count < 0 ||
      ![row.favorited_at, row.last_retrieved_at].every((date) => date === null || typeof date === "string" && Number.isFinite(Date.parse(date)))) return null;
  return { is_favorite: row.is_favorite, favorited_at: row.favorited_at, retrieval_count: row.retrieval_count,
    last_retrieved_at: row.last_retrieved_at, personal_revision: row.personal_revision };
}

export const useSchematicPersonalStore = create<State>((set, get) => ({
  scope: 0, capability: "idle", metadata: {}, pending: new Set(), uncertain: new Set(), generation: 0,
  favoriteVersion: 0, lastFavorite: null, workspaceBlocked: false, unavailable: [],
  forget: (ids) => set((state) => {
    if (!ids.length) return {};
    const metadata = { ...state.metadata }, uncertain = new Set(state.uncertain);
    for (const id of ids) { delete metadata[id]; uncertain.delete(id); }
    return { metadata, uncertain, unavailable: [...new Set([...state.unavailable, ...ids])], generation: state.generation + 1 };
  }),
  loadCapabilities: (retry = false) => {
    const session = syncPersonalScope();
    if (!session) return Promise.resolve();
    if (capabilityRequest) return capabilityRequest;
    if (!retry && get().capability !== "idle") return Promise.resolve();
    set({ capability: "loading" });
    const request = (async () => {
      try {
        const result = await personalRequest<{ personal_state_version?: number; retrieval_receipts_version?: number }>(session, "/schematics/personal-capabilities");
        if (personalSessionCurrent(session)) set({ capability: result.status === 200 && result.data?.personal_state_version === 1 && result.data.retrieval_receipts_version === 1 ? "supported" : "unavailable" });
      } catch {
        if (personalSessionCurrent(session)) set({ capability: "unavailable" });
      } finally { if (personalSessionCurrent(session)) capabilityRequest = null; }
    })();
    capabilityRequest = request;
    return request;
  },
  merge: (rows, reconcile = false) => {
    set((state) => {
      const metadata = { ...state.metadata };
      const uncertain = new Set(state.uncertain);
      for (const value of rows) {
        const row = value as { _id?: unknown; schematic_id?: unknown };
        const id = row?._id ?? row?.schematic_id;
        const parsed = parsePersonalMetadata(value);
        if (typeof id !== "string" || state.unavailable.includes(id) || !parsed || (metadata[id]?.personal_revision ?? -1) > parsed.personal_revision) continue;
        metadata[id] = parsed;
        if (reconcile && !state.pending.has(id)) uncertain.delete(id);
      }
      return { metadata, uncertain };
    });
  },
  setFavorite: async (id, favorite) => {
    const session = syncPersonalScope();
    const initial = get();
    if (!session || initial.capability !== "supported" || !initial.metadata[id] || personalAssetLocked(id) || initial.workspaceBlocked)
      return { success: false };
    set((state) => ({ pending: new Set([...state.pending, id]), generation: state.generation + 1 }));
    try {
      const result = await personalRequest<{ message?: string; code?: string }>(session, `/schematics/${id}/favorite`, "PUT", { favorite });
      if (!personalSessionCurrent(session)) return { success: false };
      if (get().unavailable.includes(id)) return { success: false };
      const parsed = parsePersonalMetadata(result.data);
      if (result.status >= 500 || result.data?.code === "PERSONAL_OUTCOME_UNKNOWN" || result.status < 400 && (!parsed || parsed.is_favorite !== favorite)) throw new Error("Unknown favorite outcome.");
      if (result.status >= 400) return { success: false, message: result.data?.message || "Could not save favorite." };
      get().merge([{ ...parsed, schematic_id: id }]);
      set((state) => ({ favoriteVersion: state.favoriteVersion + 1, lastFavorite: { id, favorite: state.metadata[id].is_favorite } }));
      return { success: true };
    } catch {
      if (personalSessionCurrent(session)) {
        set((state) => ({ uncertain: new Set([...state.uncertain, id]) }));
        return { success: false, message: "Favorite save could not be confirmed. Reload personal state before trying again." };
      }
      return { success: false };
    } finally {
      if (personalSessionCurrent(session)) set((state) => {
        const pending = new Set(state.pending); pending.delete(id);
        return { pending, generation: state.generation + 1 };
      });
    }
  },
  refreshMetadata: async (ids) => {
    const read = capturePersonalRead();
    if (!read.session || !ids.length || get().capability !== "supported") return false;
    try {
      const unique = [...new Set(ids)];
      for (let start = 0; start < unique.length; start += 100) {
        const result = await personalRequest<{ personalStates?: unknown[]; unavailableIds?: string[] }>(read.session, "/schematics/personal-state", "POST", { schematicIds: unique.slice(start, start + 100) });
        if (!personalReadCurrent(read) || result.status >= 400 || !Array.isArray(result.data?.personalStates)) return false;
        get().merge(result.data.personalStates, true);
        const unavailable = new Set((result.data.unavailableIds || []).filter((id) => unique.slice(start, start + 100).includes(id)));
        if (unavailable.size) get().forget([...unavailable]);
      }
      return true;
    } catch { return false; }
  },
}));

useUserStore.subscribe(() => { syncPersonalScope(); });
useLibraryStore.subscribe((state, previous) => {
  if (state.studioId !== previous.studioId || state.accountEpoch !== previous.accountEpoch) syncPersonalScope();
});
