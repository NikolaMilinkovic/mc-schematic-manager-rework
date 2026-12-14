import { withSchematicOperation, deferSchematicOperations, retryAfterMs } from "./schematicOperationGate";
const apiUrl = import.meta.env.VITE_BACKEND_URL;
import { useUserStore } from "../store/user_store";

type CustomFetchHeaders = Record<string, string>;

type CustomFetchResponse<TData> = {
  data: TData;
  status: number;
  headers?: Headers;
};

const LEGACY_ACTIVE_USER_KEY = "activeUser";
const USER_STORE_KEY = "user-store";

function getCookieValue(name: string): string | null {
  if (typeof document === "undefined") {
    return null;
  }

  const cookies = document.cookie.split(";").map((cookie) => cookie.trim());
  const target = cookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!target) {
    return null;
  }

  return decodeURIComponent(target.slice(name.length + 1));
}

function clearTokenCookie() {
  if (typeof document === "undefined") {
    return;
  }

  document.cookie = "token=; Max-Age=0; path=/";
}

function clearPersistedAuthState() {
  clearTokenCookie();

  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.removeItem(LEGACY_ACTIVE_USER_KEY);
  window.localStorage.removeItem(USER_STORE_KEY);
}

async function customFetch<TData = unknown>(
  url: string,
  method: string,
  body?: BodyInit | null,
  headers: CustomFetchHeaders = {},
  signal?: AbortSignal,
  options: { background?: boolean; onWaiting?: () => void; onStarted?: () => void; timeoutMs?: number } = {},
): Promise<CustomFetchResponse<TData>> {
  const token = getCookieValue("token");
  const authEpoch = useUserStore.getState().sessionEpoch;
  const defaultHeaders: CustomFetchHeaders = {
    ...(token ? { authorization: token } : {}),
  };
  const mergedHeaders = { ...defaultHeaders, ...headers };

  const guarded = (method === "POST" && ["/schematics/upload", "/schematics/upload-fawe", "/schematics/generate-metadata"].includes(url)) ||
    (["PATCH", "DELETE"].includes(method) && /^\/schematics\/[^/]+$/.test(url));
  const kind = url === "/schematics/generate-metadata" ? "generation" : "write";
  const perform = async () => {
    if (authEpoch !== useUserStore.getState().sessionEpoch || token !== getCookieValue("token")) {
      throw new DOMException("Account changed", "AbortError");
    }
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    const invalidate = () => controller.abort(new DOMException("Session changed", "AbortError"));
    const unsubscribe = guarded ? useUserStore.subscribe(() => {
      if (authEpoch !== useUserStore.getState().sessionEpoch || token !== getCookieValue("token")) invalidate();
    }) : () => {};
    if (guarded && typeof window !== "undefined") window.addEventListener?.("upload-operations-invalidated", invalidate);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    const timer = guarded || options.timeoutMs ? setTimeout(() => controller.abort(new DOMException("Request timed out", "TimeoutError")), options.timeoutMs ?? 60000) : undefined;
    try {
      options.onStarted?.();
      const result = await fetch(`${apiUrl}${url}`, { method, headers: mergedHeaders, body, signal: guarded || options.timeoutMs ? controller.signal : signal });
      if (guarded && (result.status === 429 || result.status === 503)) deferSchematicOperations(retryAfterMs(result.headers.get("Retry-After")), kind);
      const json = result.status !== 204 && result.headers.get("content-type")?.includes("application/json")
        ? await result.json() as TData : undefined;
      return { response: result, json };
    } catch (error) {
      if (guarded) deferSchematicOperations(2000, kind);
      throw error;
    } finally { clearTimeout(timer); signal?.removeEventListener("abort", abort); unsubscribe(); if (guarded && typeof window !== "undefined") window.removeEventListener?.("upload-operations-invalidated", invalidate); }
  };
  const { response, json } = guarded ? await withSchematicOperation(perform, { signal, kind, ...options }) : await perform();

  if (response.status === 401 && authEpoch === useUserStore.getState().sessionEpoch &&
      (headers.authorization ?? token) === getCookieValue("token")) {
    window.dispatchEvent?.(new Event("upload-session-invalidated"));
    clearPersistedAuthState();

    if (
      typeof window !== "undefined" &&
      window.location.pathname !== "/login"
    ) {
      const returnTo = window.location.pathname;
      const loginPath = (/^\/library\/schematics\/[^/?#]+$/.test(returnTo) ||
        /^\/library\/models-entities(?:\/[a-f\d]{24})?$/i.test(returnTo) ||
        /^\/projects\/[a-f\d]{24}\/models-entities$/i.test(returnTo))
        ? `/login?returnTo=${encodeURIComponent(returnTo)}`
        : "/login";
      window.location.replace(loginPath);
    }
  }

  if (response.status === 204) {
    return { data: undefined as TData, status: response.status, headers: response.headers };
  }

  const contentType = response.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    return { data: json as TData, status: response.status, headers: response.headers };
  }

  return { data: response as TData, status: response.status, headers: response.headers };
}

export default customFetch;
