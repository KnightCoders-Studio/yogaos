// Assistant Leo: how the browser talks to the YogaOS API (base URL, staff token, active studio).
// Every Leo request goes through leoFetch so the auth headers are added in one place.

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1').replace(/\/+$/, '');

const TOKEN_KEY = 'yogaos_management_token';
const TENANT_KEY = 'yogaos_management_tenant_id';

export function leoAuthHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const h: Record<string, string> = {};
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const tenant = localStorage.getItem(TENANT_KEY);
    if (token) h.Authorization = `Bearer ${token}`;
    if (tenant) h['X-Tenant-ID'] = tenant;
  } catch {
    /* storage blocked */
  }
  return h;
}

/** fetch against the API with the staff token. `path` starts with "/assistant/...". */
export function leoFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  for (const [k, v] of Object.entries(leoAuthHeaders())) if (!headers.has(k)) headers.set(k, v);
  if (init.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`${API_BASE}${path}`, { ...init, headers, cache: 'no-store' });
}

/** The API's error message from a non-2xx JSON body ({success:false, error:{message, details}}). */
export function apiErrorMessage(data: unknown, fallback: string): string {
  const e = (data as { error?: { message?: unknown } | string } | null)?.error;
  if (typeof e === 'string' && e) return e;
  if (e && typeof e === 'object' && typeof e.message === 'string' && e.message) return e.message;
  return fallback;
}

/** GET/POST JSON and unwrap `{success, data}`. Throws Error(message) with `.status`. */
export async function leoJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await leoFetch(path, init);
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(apiErrorMessage(body, `Request failed (${res.status})`)) as Error & { status: number; body: unknown };
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return ((body as { data?: T })?.data ?? body) as T;
}
