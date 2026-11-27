// The one HTTP client every page uses to talk to the SafeZone API.
// Base URL comes from NEXT_PUBLIC_API_BASE_URL (see frontend/.env.example). It is inlined at build time,
// so set it in Vercel before building. NEXT_PUBLIC_API_URL is still read as a fallback for older setups.
// No React and no runtime imports, so node tests can load this file directly.

const RAW_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
export const API_BASE_URL = RAW_BASE.replace(/\/+$/, '');

export type ApiErrorKind = 'network' | 'client' | 'server';

/** Thrown for every failed call. `status` is 0 for network failures (API down, CORS refused, DNS). */
export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number;
  readonly path: string;
  readonly detail: string;
  constructor(kind: ApiErrorKind, status: number, path: string, detail: string) {
    super(describe(kind, status, detail));
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.path = path;
    this.detail = detail;
  }
}

function describe(kind: ApiErrorKind, status: number, detail: string): string {
  if (kind === 'network') return `Cannot reach the SafeZone API at ${API_BASE_URL}. Check it is running and allows this site (SAFEZONE_CORS_ORIGINS).`;
  if (kind === 'server') return `The SafeZone API had a problem (HTTP ${status}). Try again in a moment.`;
  return detail ? `${detail} (HTTP ${status})` : `Request refused (HTTP ${status})`;
}

/** FastAPI puts a string or a list of validation errors in `detail`. */
export function detailText(body: unknown): string {
  if (!body || typeof body !== 'object' || !('detail' in body)) return '';
  const detail = (body as { detail: unknown }).detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail.map((d) => (d && typeof d === 'object' && 'msg' in d ? String((d as { msg: unknown }).msg) : String(d))).join('; ');
  }
  return '';
}

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
};

/** Low-level call. Resolves with the JSON body, or throws ApiError (AbortError passes through untouched). */
export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal } = options;
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method, signal, cache: 'no-store',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiError('network', 0, path, e instanceof Error ? e.message : String(e));
  }
  if (!response.ok) {
    let detail = '';
    try { detail = detailText(await response.json()); } catch { /* not JSON: keep the status */ }
    throw new ApiError(response.status >= 500 ? 'server' : 'client', response.status, path, detail);
  }
  return (await response.json()) as T;
}

/** Same as apiFetch, but a 404 resolves to null (endpoints that are optional or off outside demo mode). */
export async function apiFetchOptional<T>(path: string, options: RequestOptions = {}): Promise<T | null> {
  try {
    return await apiFetch<T>(path, options);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

/** A message that is safe to show a caregiver for any thrown value. */
export function errorMessage(e: unknown, fallback = 'Something went wrong. Try again.'): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error && e.message) return e.message;
  return fallback;
}

const p = (patientId: string) => `/patients/${encodeURIComponent(patientId)}`;

/** Paths of every endpoint the frontend uses, in one place (must match backend/main.py). */
export const paths = {
  health: () => '/health',
  locations: () => '/locations',
  location: (id: string) => `${p(id)}/location`,
  history: (id: string, limit = 1000) => `${p(id)}/history?limit=${limit}`,
  safeZones: (id: string) => `${p(id)}/safe-zones`,
  places: (id: string) => `${p(id)}/places`,
  contacts: (id: string) => `${p(id)}/contacts`,
  risk: (id: string) => `${p(id)}/risk`,
  riskHistory: (id: string, limit = 1000) => `${p(id)}/risk/history?limit=${limit}`,
  alerts: (id: string, limit = 100) => `${p(id)}/alerts?limit=${limit}`,
  acknowledge: (id: string, alertId: number) => `${p(id)}/alerts/${alertId}/acknowledge`,
  outings: (id: string) => `${p(id)}/outings`,
  outing: (id: string, outingId: string) => `${p(id)}/outings/${encodeURIComponent(outingId)}`,
  outingEvents: (id: string, outingId: string) => `${p(id)}/outings/${encodeURIComponent(outingId)}/events`,
  outingAsk: (id: string, outingId: string) => `${p(id)}/outings/${encodeURIComponent(outingId)}/ask`,
  checkin: (token: string) => `/checkin/${encodeURIComponent(token)}`,
  demoClock: () => '/demo/clock',
  demoReset: () => '/demo/reset',
} as const;

// ---- Response shapes the backend returns (backend/main.py, backend/outings.py) ----------------
// Domain types (Location, Zone, Risk, Outing, ...) live in lib/caregiver/data.ts and lib/caregiver/outings.ts;
// these are the envelope shapes around them.

export type Health = { status: 'ok'; mode: string; demo?: boolean };
export type StoredReading = { id: number; status: 'stored' };
export type LocationIn = { patient_id: string; latitude: number; longitude: number; timestamp: string; accuracy_m: number; scenario: string };
export type ZonesResponse<Z> = { patient_id: string; revision: string; zones: Z[] };
export type PlacesResponse<P> = { patient_id: string; places: P[] };
export type ContactsResponse<C> = { patient_id: string; contacts: C[]; helper_note: string };
export type OutingsResponse<O> = { patient_id: string; at: string; outings: O[] };
export type AskResponse = { kind: string; delivered: boolean; companion_connected: boolean };
export type CheckinView = {
  title: string; place_name: string; start: string; end: string; phase: string;
  prompt: 'depart' | 'arrive' | 'checkin' | 'none'; travel_min: number; travel_until: string | null; companion_name: string;
};
export type CheckinRecorded = { status: 'recorded'; action: string };
export type ClockSnapshot = { enabled: boolean; now: string; speed: number };
