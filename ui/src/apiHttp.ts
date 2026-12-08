import { apiFetch } from "./apiTransport";
import { decodeApiTitles } from "./htmlEntities";
import { subscribe } from "./events";
import { shareInFlight } from "./shareInFlight";

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string, public readonly detail?: string) {
    super(message);
    this.name = "ApiError";
  }
}

export async function http<T>(path: string, init?: RequestInit, options?: { suppressAuthenticationNavigation?: boolean }): Promise<T> {
  const res = await apiFetch(`/api${path}`, {
    headers: init?.body instanceof FormData ? undefined : { "Content-Type": "application/json" },
    ...init,
  }, options);
  if ((init?.method ?? "GET").toUpperCase() !== "GET") invalidatePageGets();
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError((body as any).error ?? `HTTP ${res.status}`, res.status, (body as any).code, (body as any).detail);
  }
  return decodeApiTitles(await res.json()) as T;
}

export function sharedGet<T>(key: string, path: string, options?: { suppressAuthenticationNavigation?: boolean }): Promise<T> {
  return shareInFlight(key, () => http<T>(path, undefined, options));
}

const pageResources = new Map<string, Promise<unknown>>();

/**
 * Resources every screen reads while it starts (settings, auth status, plugins, child status).
 * One request serves the whole page load until something invalidates it: any successful or failed
 * write, one of the events below, or a caller that needs the server's current answer (`fresh`).
 * Failed requests are never kept.
 */
export function pageGet<T>(key: string, path: string, options?: { suppressAuthenticationNavigation?: boolean; fresh?: boolean }): Promise<T> {
  if (options?.fresh) pageResources.delete(key);
  const current = pageResources.get(key) as Promise<T> | undefined;
  if (current) return current;
  const request = http<T>(path, undefined, options);
  pageResources.set(key, request);
  request.catch(() => { if (pageResources.get(key) === request) pageResources.delete(key); });
  return request;
}

export function invalidatePageGets(): void {
  pageResources.clear();
}

// Events announcing that server-owned settings, plugins or profiles changed. This listener is
// registered with the module, so it runs before any component's handler for the same event.
if (typeof window !== "undefined") {
  for (const event of ["app-settings-changed", "plugins-changed", "profiles-changed"]) subscribe(event, invalidatePageGets);
}
