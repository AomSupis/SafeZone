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
  /** Give up after this many ms. The fetch then rejects with a 'TimeoutError', which surfaces as a network ApiError. */
  timeoutMs?: number;
};

/** URL for things the browser loads itself (<img>, <video>, <a href>), e.g. apiUrl(paths.checkinMedia(id, mediaId)). */
export const apiUrl = (path: string) => `${API_BASE_URL}${path}`;

function withTimeout(signal?: AbortSignal, timeoutMs?: number): AbortSignal | undefined {
  if (timeoutMs === undefined) return signal;
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

/** Low-level call. Resolves with the JSON body, or throws ApiError (AbortError passes through untouched). */
export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal, timeoutMs } = options;
  return send<T>(path, {
    method, signal: withTimeout(signal, timeoutMs),
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Multipart POST for file uploads. No Content-Type header: the browser sets it with the boundary. Errors as apiFetch. */
export async function apiFetchForm<T>(path: string, form: FormData, options: Pick<RequestOptions, 'signal' | 'timeoutMs'> = {}): Promise<T> {
  return send<T>(path, { method: 'POST', body: form, signal: withTimeout(options.signal, options.timeoutMs) });
}

/** Shared by apiFetch and apiFetchForm: runs the request and maps every failure to ApiError. */
async function send<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), { ...init, cache: 'no-store' });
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
  incidents: (id: string, status: 'open' | 'found' | 'all' = 'all') => `${p(id)}/incidents?status=${status}`,
  incident: (id: string, incidentId: number) => `${p(id)}/incidents/${incidentId}`,
  incidentReply: (id: string, incidentId: number) => `${p(id)}/incidents/${incidentId}/reply`,
  incidentFound: (id: string, incidentId: number) => `${p(id)}/incidents/${incidentId}/found`,
  incidentsEscalate: (id: string) => `${p(id)}/incidents/escalate`,
  recipients: (id: string) => `${p(id)}/recipients`,
  healthSample: (id: string) => `${p(id)}/health/sample`,
  /** Live sample heart rate on the demo clock (backend/health_live.py). Sample only. */
  healthLive: (id: string) => `${p(id)}/health/live`,
  /** Demo connect switches for Garmin / Whoop / Apple Watch (backend/health_portals.py). Writes 404 without SAFEZONE_DEMO=1. */
  healthPortals: (id: string) => `${p(id)}/health/portals`,
  /** Care services (backend/care_services.py): future integrations, stubs only. Request 404s without SAFEZONE_DEMO=1. */
  careServices: (id: string) => `${p(id)}/care-services`,
  careServiceRequest: (id: string, service: string) => `${p(id)}/care-services/${encodeURIComponent(service)}/request`,
  healthPortal: (id: string, provider: HealthPortalId, action: 'connect' | 'disconnect') => `${p(id)}/health/portals/${encodeURIComponent(provider)}/${action}`,
  /** Voice check-in seam: the backend answers 501 until Lucas's voice bot lands. */
  voiceCheckin: (id: string) => `${p(id)}/checkins/voice`,
  /** Shared check-in feed: posts with photos or video, and comments. Pass beforeId to page back. */
  checkins: (id: string, beforeId?: number) => `${p(id)}/checkins${beforeId === undefined ? '' : `?before_id=${beforeId}`}`,
  checkinComments: (id: string, postId: number) => `${p(id)}/checkins/${postId}/comments`,
  checkinMedia: (id: string, mediaId: string) => `${p(id)}/checkins/media/${encodeURIComponent(mediaId)}`,
  /** Care companion routes. `sub` is the rest of the path, e.g. '/sessions' or '/reports/overview?tz=...'. */
  companion: (id: string, sub = '') => `${p(id)}/companion${sub}`,
  /** POST: the caregiver has read a shared conversation summary (idempotent; only shared reports). */
  companionReview: (id: string, reportId: string) => `${p(id)}/companion/reports/${encodeURIComponent(reportId)}/review`,
  /** Caregiver Timeline, grouped by day in `tz` (the patient's timezone). Pass the last reply's `next_before` to page back. */
  timeline: (id: string, q: { filter?: 'all' | 'alerts' | 'chats'; tz?: string; before?: string | null; limit?: number } = {}) => {
    const query = new URLSearchParams({ filter: q.filter ?? 'all', tz: q.tz ?? 'Asia/Bangkok' });
    if (q.before) query.set('before', q.before);
    if (q.limit !== undefined) query.set('limit', String(q.limit));
    return `${p(id)}/timeline?${query}`;
  },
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

// ---- Alert ladder (backend/incidents.py). Every step is a mock: nothing is sent or dialled. ----
export type IncidentStepKind = 'line' | 'reply' | 'call' | 'found' | 'health' | 'care_help' | 'fall' | 'zone_exit';
export type Channel = 'line' | 'call';
export type DeliveryStatus = 'pending' | 'mock_recorded' | 'sent' | 'failed' | 'skipped';
/** One message to one relative for one ladder step. Mock notifiers record 'mock_recorded'. */
export type Delivery = {
  recipient_id: string; recipient_name: string; channel: Channel; status: DeliveryStatus;
  detail: string; provider_ref: string | null; updated_at: string;
};
export type IncidentStep = { kind: IncidentStepKind; at: string; delivery: 'mock' | null; note: string; by: string | null; deliveries: Delivery[] };
/** Ladder state machine (backend/ladder/states.py): line_sent → replied | calling → found. */
export type IncidentStage = 'line_sent' | 'replied' | 'calling' | 'found';
export type Incident = {
  id: number; patient_id: string; alert_id: number; status: 'open' | 'found'; stage: IncidentStage;
  opened_at: string; found_at: string | null; found_by: string | null;
  /** When the mock phone call happens if nobody replies; null once replied, called or found. */
  call_due_at: string | null; call_after_s: number;
  /** True while both notifiers are mocks (nothing is really sent or dialled). */
  mock: boolean; steps: IncidentStep[];
  state: IncidentStage; allowed_actions: ('reply' | 'found')[];
};
/** Relatives the ladder alerts, in priority order. Served only in demo mode (personal data). */
export type Recipient = {
  id: string; name: string; relation: string; channels: Channel[];
  line_user_id?: string | null; phone?: string | null; priority: number;
};
export type RecipientsResponse = { patient_id: string; recipients: Recipient[]; placeholder: boolean };
export type EscalateResponse = { escalated: number[] };

// ---- Health tab sample data (backend/health_sample.py). Sample only; connectors are roadmap. ----
export type HealthSource = { id: 'whoop' | 'apple_watch' | 'garmin'; name: string; status: 'roadmap' | 'live' | 'unconfigured' | 'sample'; note?: string };
export type HealthDay = { date: string; steps: number; resting_hr: number; sleep_h: number; hrv_ms: number };
export type HealthProviderStatus = 'live' | 'sample' | 'unconfigured';
export type HealthProviderView = {
  requested: 'sample' | 'garmin';
  active: { id: 'sample' | 'garmin'; status: HealthProviderStatus; fallback: boolean };
  garmin: { status: 'live' | 'unconfigured' };
};
export type HealthSample = {
  patient_id: string; sample: boolean; label: string; sources: HealthSource[];
  metrics: { key: keyof Omit<HealthDay, 'date'>; unit: string }[]; days: HealthDay[]; thresholds_note: string;
  provider?: HealthProviderView;
};
/** Demo connection portals (backend/health_portals.py). `source: 'sample'` is a demo switch over the sample week;
 * `source: 'export'` is only Garmin, and only when a real personal data export is configured (not switchable). */
export type HealthPortalId = 'garmin' | 'whoop' | 'apple_watch';
export type HealthPortal = {
  id: HealthPortalId; name: string; state: 'connected' | 'disconnected'; connected_at: string | null;
  source: 'sample' | 'export'; demo: boolean; label: string; switchable: boolean;
};
export type HealthPortals = { patient_id: string; source: 'sample'; demo: true; label: string; writable: boolean; portals: HealthPortal[] };
/** One heart-rate tick. `activity` comes from the latest readings: outside every zone (not paused) is 'wandering'.
 * `above_threshold` is a sample spike; the server may already have opened or attached a ladder incident. */
export type HealthLiveAlert = {
  incident_id: number; stage: IncidentStage; status: 'open' | 'found';
  mock: boolean; sample: true; source: 'heart_rate' | 'attached';
};
export type HealthLive = {
  patient_id: string; sample: true; label: string; at: string; tick_s: number;
  activity: 'resting' | 'walking' | 'wandering'; activity_since: string | null;
  last_reading_at: string | null; stale: boolean; moving: boolean;
  heart_rate: { bpm: number; unit: 'bpm'; resting_bpm: number; threshold_bpm: number; above_threshold: boolean };
  thresholds_note: string; alert: HealthLiveAlert | null;
  provider?: HealthProviderView;
};

// ---- Voice check-in seam (backend/voice_checkin_contract.py). Agreed shape only; Lucas implements it. ----
export type VoiceCheckinSummaryIn = {
  recorded_at: string; duration_s: number; language: 'th' | 'en'; transcript: string; summary: string;
  mood?: 'good' | 'ok' | 'low' | 'unknown'; movement_note?: string | null; source?: 'ai' | 'manual';
};
/** Planned 201 response once implemented. Today the route answers 501. */
export type VoiceCheckinStored = { id: number; patient_id: string; recorded_at: string; summary: string; mood: string; stored: true };
