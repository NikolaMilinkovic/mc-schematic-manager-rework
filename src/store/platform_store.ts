import { create } from "zustand";
import customFetch from "../lib/custom_fetch";
import { getAuthCredential } from "../lib/auth";
import {
  compareProjects,
  parseProject,
  type Project,
} from "../lib/projectContracts";
import { useUserStore } from "./user_store";

type CreateDraft = { key: string; name: string; description: string };
type State = {
  status: "idle" | "loading" | "ready" | "unavailable";
  catalog: boolean;
  projectsEnabled: boolean;
  modelEntitiesEnabled: boolean;
  assetFilesEnabled: boolean;
  fileLimits: { max_file_bytes: number; max_files_per_asset: number; max_asset_bytes: number };
  projects: Project[];
  byId: Record<string, Project>;
  loading: boolean;
  error: string | null;
  page: number;
  total: number;
  createDraft: CreateDraft | null;
  projectVersion: number;
  pendingPins: Set<string>;
  uncertainPins: Set<string>;
};
const initial = (): State => ({
  status: "idle",
  catalog: false,
  projectsEnabled: false,
  modelEntitiesEnabled: false,
  assetFilesEnabled: false,
  fileLimits: { max_file_bytes: 50 * 1048576, max_files_per_asset: 100, max_asset_bytes: 500 * 1048576 },
  projects: [],
  byId: {},
  loading: false,
  error: null,
  page: 0,
  total: 0,
  createDraft: null,
  projectVersion: 0,
  pendingPins: new Set(),
  uncertainPins: new Set(),
});
export const usePlatformStore = create<State>(() => initial());
let identity: string | null = null;
let generation = 0;
let listRequest = 0;
let listPending: Promise<void> | null = null;
let capabilityRequest: Promise<void> | null = null;
const deleted = new Set<string>();

function invalidateProjectList() {
  listRequest++;
  listPending = null;
}

export function platformIdentity() {
  const { activeUser: user, sessionEpoch } = useUserStore.getState();
  const credential = getAuthCredential();
  return user && credential
    ? JSON.stringify([
        user._id,
        user.role,
        user.parent_user_id,
        sessionEpoch,
        credential,
      ])
    : null;
}
function sync() {
  const next = platformIdentity();
  if (next !== identity) {
    identity = next;
    generation++;
    invalidateProjectList();
    capabilityRequest = null;
    deleted.clear();
    usePlatformStore.setState(initial());
  }
  return generation;
}
export async function projectRequest<T>(
  path: string,
  method = "GET",
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const captured = sync(),
    key = identity;
  if (!key) throw new Error("Sign in to continue.");
  const response = await customFetch<T>(
    path,
    method,
    body === undefined ? undefined : JSON.stringify(body),
    {
      ...headers,
      authorization: getAuthCredential()!,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    undefined,
    { timeoutMs: 60000 },
  );
  if (captured !== generation || key !== platformIdentity())
    throw new Error("Account changed. Reload before continuing.");
  return response;
}
export function loadPlatformCapabilities(retry = false): Promise<void> {
  sync();
  if (!identity || (!retry && usePlatformStore.getState().status !== "idle"))
    return capabilityRequest ?? Promise.resolve();
  const captured = generation;
  usePlatformStore.setState({ status: "loading" });
  const pending = (async () => {
    try {
      const result = await projectRequest<{
        contract_version?: number;
        features?: { projects?: boolean; project_catalog?: boolean; model_entities?: boolean; asset_files?: boolean };
        limits?: { max_file_bytes: number; max_files_per_asset: number; max_asset_bytes: number };
      }>("/platform/capabilities");
      if (captured !== generation) return;
      const valid = result.status === 200 && result.data.contract_version === 1;
      usePlatformStore.setState({
        status: valid ? "ready" : "unavailable",
        catalog: valid && result.data.features?.project_catalog === true,
        projectsEnabled: valid && result.data.features?.projects === true,
        modelEntitiesEnabled: valid && result.data.features?.model_entities === true,
        assetFilesEnabled: valid && result.data.features?.asset_files === true,
        ...(valid && result.data.limits && Object.values(result.data.limits).every(value => typeof value === "number" && Number.isSafeInteger(value) && value > 0) ? { fileLimits: result.data.limits } : {}),
      });
    } catch {
      if (captured === generation)
        usePlatformStore.setState({
          status: "unavailable",
          catalog: false,
          projectsEnabled: false,
          modelEntitiesEnabled: false,
          assetFilesEnabled: false,
        });
    }
  })();
  capabilityRequest = pending;
  return pending;
}
function remember(row: Project, pinWrite = false) {
  if (
    deleted.has(row._id) ||
    (!pinWrite && usePlatformStore.getState().pendingPins.has(row._id))
  )
    return false;
  const current = usePlatformStore.getState().byId[row._id];
  if (current && current.revision > row.revision) return false;
  usePlatformStore.setState((state) => ({
    byId: { ...state.byId, [row._id]: row },
    projects: state.projects
      .map((item) => (item._id === row._id ? row : item))
      .sort(compareProjects),
  }));
  return true;
}
export function loadProjects(more = false, force = false): Promise<void> {
  sync();
  const state = usePlatformStore.getState();
  if (!state.catalog) return Promise.resolve();
  if (listPending) return listPending;
  // A loaded page (including an empty catalog) stays valid until a write or
  // explicit refresh. Navigation must also preserve any loaded later pages.
  if (
    !force &&
    !state.error &&
    state.page > 0 &&
    (!more || state.projects.length >= state.total)
  )
    return Promise.resolve();
  const captured = generation,
    request = ++listRequest;
  const page = more ? state.page + 1 : 1;
  usePlatformStore.setState({ loading: true, error: null });
  const pending = fetchProjectPage();
  listPending = pending;
  return pending;

  async function fetchProjectPage() {
    try {
      const result = await projectRequest<{ projects: unknown[]; total: number }>(
        `/projects?page=${page}&limit=100`,
      );
      if (request !== listRequest || captured !== generation) return;
      if (
        result.status !== 200 ||
        !Array.isArray(result.data.projects) ||
        !Number.isSafeInteger(result.data.total) ||
        result.data.total < 0
      )
        throw new Error("Could not load projects.");
      const rows = result.data.projects
        .map(parseProject)
        .filter((row) => !deleted.has(row._id));
      for (const row of rows) remember(row);
      usePlatformStore.setState((state) => ({
        projects: [
          ...new Map(
            [...(more ? state.projects : []), ...rows].map((row) => [
              row._id,
              state.byId[row._id] ?? row,
            ]),
          ).values(),
        ].sort(compareProjects),
        total: result.data.total,
        page,
        loading: false,
        error: null,
      }));
    } catch (error) {
      if (request === listRequest && captured === generation)
        usePlatformStore.setState({
          loading: false,
          error:
            error instanceof Error ? error.message : "Could not load projects.",
        });
    } finally {
      if (request === listRequest && captured === generation) listPending = null;
    }
  }
}
export async function loadProject(id: string) {
  const result = await projectRequest<Project & { message?: string }>(
    `/projects/${id}`,
  );
  if (result.status !== 200)
    throw Object.assign(
      new Error(result.data?.message || "Project unavailable."),
      { status: result.status },
    );
  const row = parseProject(result.data);
  if (remember(row) && usePlatformStore.getState().uncertainPins.has(id)) {
    usePlatformStore.setState((state) => ({
      uncertainPins: new Set(
        [...state.uncertainPins].filter((value) => value !== id),
      ),
      projectVersion: state.projectVersion + 1,
    }));
  }
  return row;
}

export async function searchProjects(search: string, page: number) {
  const query = new URLSearchParams({
    search,
    page: String(page),
    limit: "25",
  });
  const result = await projectRequest<{ projects: unknown[]; total: number }>(
    `/projects?${query}`,
  );
  if (
    result.status !== 200 ||
    !Array.isArray(result.data.projects) ||
    !Number.isSafeInteger(result.data.total) ||
    result.data.total < 0
  )
    throw new Error("Could not search projects.");
  const rows = result.data.projects
    .map(parseProject)
    .filter((row) => !deleted.has(row._id));
  for (const row of rows) remember(row);
  return { rows, total: result.data.total };
}

export async function setProjectPinned(project: Project, pinned: boolean) {
  const captured = sync();
  const state = usePlatformStore.getState();
  if (
    state.pendingPins.has(project._id) ||
    state.uncertainPins.has(project._id)
  )
    throw new Error("Reload this project before changing its pin.");
  const current = state.byId[project._id] ?? project;
  if (current.revision !== project.revision)
    throw new Error("Project changed. Reload before changing its pin.");
  invalidateProjectList();
  usePlatformStore.setState({
    pendingPins: new Set([...state.pendingPins, project._id]),
    loading: false,
  });
  remember({ ...project, is_pinned: pinned }, true);
  try {
    const result = await projectRequest<Project & { message?: string }>(
      `/projects/${project._id}`,
      "PATCH",
      {
        is_pinned: pinned,
        expected_revision: project.revision,
      },
    );
    if (result.status !== 200)
      throw Object.assign(
        new Error(result.data?.message || "Could not save project pin."),
        { status: result.status },
      );
    const saved = parseProject(result.data);
    if (
      saved._id !== project._id ||
      saved.revision !== project.revision + 1 ||
      saved.is_pinned !== pinned
    )
      throw new Error("Project pin result unconfirmed.");
    remember(saved, true);
    usePlatformStore.setState((state) => ({
      projectVersion: state.projectVersion + 1,
    }));
  } catch (error) {
    if (captured === generation) {
      remember(project, true);
      const status = (error as { status?: number }).status;
      const reconcile = status === undefined || status >= 500 || status === 409;
      if (reconcile)
        usePlatformStore.setState((state) => ({
          uncertainPins: new Set([...state.uncertainPins, project._id]),
        }));
      if (reconcile)
        throw new Error(
          "Project pin could not be confirmed. Reload the project before trying again.",
        );
    }
    throw error;
  } finally {
    if (captured === generation) {
      usePlatformStore.setState((state) => ({
        pendingPins: new Set(
          [...state.pendingPins].filter((id) => id !== project._id),
        ),
      }));
      invalidateProjectList();
      void loadProjects(false, true);
    }
  }
}
export async function saveProject(
  project: Project | null,
  name: string,
  description: string,
) {
  sync();
  const account = platformIdentity();
  const state = usePlatformStore.getState();
  const draft = project
    ? null
    : (state.createDraft ?? { key: crypto.randomUUID(), name, description });
  if (draft) usePlatformStore.setState({ createDraft: draft });
  const result = await projectRequest<
    { project?: Project; message?: string; code?: string } & Partial<Project>
  >(
    project ? `/projects/${project._id}` : "/projects",
    project ? "PATCH" : "POST",
    project
      ? { name, description, expected_revision: project.revision }
      : { name: draft!.name, description: draft!.description },
    draft ? { "Idempotency-Key": draft.key } : {},
  );
  if (result.status >= 400) {
    if (draft && result.status < 500)
      usePlatformStore.setState({ createDraft: null });
    throw new Error(
      result.data?.message ||
        "Save result unconfirmed. Retry the same details to check the result.",
    );
  }
  const row = parseProject(project ? result.data : result.data.project);
  remember(row);
  usePlatformStore.setState((state) => ({
    createDraft: null,
    projectVersion: state.projectVersion + 1,
  }));
  invalidateProjectList();
  await loadProjects(false, true);
  if (account !== platformIdentity())
    throw new Error("Account changed. Reload before continuing.");
  return row;
}
export async function removeProject(project: Project) {
  const result = await projectRequest<{
    message?: string;
    deleted?: boolean;
    project_id?: string;
    revision?: number;
  }>(`/projects/${project._id}`, "DELETE", {
    expected_revision: project.revision,
  });
  if (
    result.status !== 200 ||
    result.data.deleted !== true ||
    result.data.project_id !== project._id ||
    result.data.revision !== project.revision + 1
  )
    throw new Error(
      result.data?.message ||
        "Delete result unconfirmed. Retry to check the result.",
    );
  deleted.add(project._id);
  invalidateProjectList();
  usePlatformStore.setState((state) => ({
    projects: state.projects.filter((row) => row._id !== project._id),
    byId: Object.fromEntries(
      Object.entries(state.byId).filter(([id]) => id !== project._id),
    ),
    total: Math.max(0, state.total - 1),
    loading: false,
    projectVersion: state.projectVersion + 1,
  }));
}
useUserStore.subscribe(() => {
  if (platformIdentity() !== identity) sync();
});
