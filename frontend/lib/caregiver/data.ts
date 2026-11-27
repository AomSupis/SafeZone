'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { API, DEMO_STALE_AFTER_S, PATIENT_ID, POLL_MS, ROUTE_TOLERANCE_M, STALE_AFTER_S } from './config';
import { assessRoutePoint, distance, type Coordinate, type RouteReading } from '../simulator';
import { USUAL_ROUTE as PATIENT_ROUTE } from './patient';
import type { Lang } from './i18n';
import { localise } from './patient';
import { clockNow, clockSpeed, isDemoClock, syncClock, type ClockInfo } from './clock';
import { outingAlertSpecs, type Outing, type OutingAlertKind, type OutingInput } from './outings';

export type { Outing, OutingInput } from './outings';

export const localiseZone = <Z extends { name: string }>(z: Z, lang: Lang): Z => ({ ...z, name: localise(z.name, lang) });

export type Location = { id: number; patient_id: string; latitude: number; longitude: number; timestamp: string; accuracy_m: number; scenario: string };
export type CircleZone = { shape?: 'circle'; name: string; latitude: number; longitude: number; radius_m: number };
/** Drawn zone: [latitude, longitude] corners; the backend closes the shape. */
export type PolygonZone = { shape: 'polygon'; name: string; points: [number, number][] };
export type Zone = CircleZone | PolygonZone;
export type ZoneDetail = Zone & { distance_m: number; edge_distance_m?: number; state: 'inside' | 'outside' | 'uncertain' };
export type PlaceKind = 'home' | 'family' | 'shops' | 'health' | 'temple' | 'park' | 'other';
export type Place = { name: string; kind: PlaceKind; latitude: number; longitude: number; use_in_alerts: boolean };
export type EmergencyContact = { name: string; role: string; phone: string; notes: string };
export type GeofenceState = 'inside' | 'outside' | 'uncertain' | 'unconfigured';
export type Risk = {
  id: number; location_id: number; timestamp: string; geofence_state: GeofenceState; risk_level: string;
  reasons: string[]; crossing: 'exit' | 'entry' | null; zones: ZoneDetail[]; configuration_revision: string; out_of_order: boolean;
  paused?: boolean; outing_ids?: string[];
};
export type ApiAlert = { id: number; patient_id: string; location_id: number; timestamp: string; message: string; acknowledged_at: string | null };

export type Snapshot = {
  history: Location[];
  latest: Location | null;
  zones: Zone[];
  risks: Risk[];
  risk: Risk | null;
  alerts: ApiAlert[];
  places: Place[];
  contacts: EmergencyContact[];
  helperNote: string;
  outings: Outing[];
};

const EMPTY: Snapshot = { history: [], latest: null, zones: [], risks: [], risk: null, alerts: [], places: [], contacts: [], helperNote: '', outings: [] };

async function getJson<T>(path: string, signal: AbortSignal, allow404 = false): Promise<T | null> {
  const response = await fetch(`${API}${path}`, { cache: 'no-store', signal });
  if (allow404 && response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as T;
}

/** Polls the demo backend. Latest reading = last item of history (backend sorts by time). */
export function useSafeZone() {
  const [data, setData] = useState<Snapshot>(EMPTY);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(() => clockNow());
  // Drop a poll that started before an acknowledgement finished, so it can't undo it.
  const revision = useRef(0);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const startedAt = revision.current;
      try {
        const id = encodeURIComponent(PATIENT_ID);
        const sentAt = Date.now();
        const [, history, zones, risks, alerts, places, contacts, outings] = await Promise.all([
          getJson<ClockInfo>('/demo/clock', controller.signal, true).then((info) => syncClock(info, (sentAt + Date.now()) / 2)),
          getJson<Location[]>(`/patients/${id}/history?limit=1000`, controller.signal),
          getJson<{ zones: Zone[] }>(`/patients/${id}/safe-zones`, controller.signal),
          getJson<Risk[]>(`/patients/${id}/risk/history?limit=1000`, controller.signal),
          getJson<ApiAlert[]>(`/patients/${id}/alerts?limit=100`, controller.signal),
          getJson<{ places: Place[] }>(`/patients/${id}/places`, controller.signal, true),
          getJson<{ contacts: EmergencyContact[]; helper_note: string }>(`/patients/${id}/contacts`, controller.signal, true),
          getJson<{ outings: Outing[] }>(`/patients/${id}/outings`, controller.signal, true),
        ]);
        if (!active || startedAt !== revision.current) return;
        const h = history ?? [];
        const r = risks ?? [];
        setData({
          history: h, latest: h.at(-1) ?? null, zones: zones?.zones ?? [], risks: r, risk: r.at(-1) ?? null, alerts: alerts ?? [],
          places: places?.places ?? [], contacts: contacts?.contacts ?? [], helperNote: contacts?.helper_note ?? '',
          outings: outings?.outings ?? [],
        });
        setError('');
        setLoaded(true);
      } catch (e) {
        if (active && !(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof Error ? e.message : 'unreachable');
      } finally {
        if (active) timer = setTimeout(refresh, POLL_MS);
      }
    }
    void refresh();
    // Tick faster when the demo clock is sped up, so countdowns and elapsed times keep moving.
    const clock = setInterval(() => setNow((previous) => { const t = clockNow(); return clockSpeed() > 1 || t - previous >= 1000 ? t : previous; }), 250);
    return () => { active = false; controller.abort(); clearTimeout(timer); clearInterval(clock); };
  }, []);

  const acknowledge = useCallback(async (alertId: number) => {
    const response = await fetch(`${API}/patients/${encodeURIComponent(PATIENT_ID)}/alerts/${alertId}/acknowledge`, { method: 'POST' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const updated = (await response.json()) as ApiAlert;
    revision.current += 1;
    setData((d) => ({ ...d, alerts: d.alerts.map((a) => (a.id === alertId ? updated : a)) }));
  }, []);

  /** PUT a whole list and keep the reply, so the next poll can't show the old version. */
  const put = useCallback(async <T,>(path: string, body: unknown): Promise<T> => {
    const response = await fetch(`${API}/patients/${encodeURIComponent(PATIENT_ID)}${path}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    revision.current += 1;
    return (await response.json()) as T;
  }, []);

  const saveZones = useCallback(async (zones: Zone[]) => {
    const saved = await put<{ zones: Zone[] }>('/safe-zones', { zones });
    setData((d) => ({ ...d, zones: saved.zones }));
  }, [put]);
  const savePlaces = useCallback(async (places: Place[]) => {
    const saved = await put<{ places: Place[] }>('/places', { places });
    setData((d) => ({ ...d, places: saved.places }));
  }, [put]);
  const saveContacts = useCallback(async (contacts: EmergencyContact[], helperNote: string) => {
    const saved = await put<{ contacts: EmergencyContact[]; helper_note: string }>('/contacts', { contacts, helper_note: helperNote });
    setData((d) => ({ ...d, contacts: saved.contacts, helperNote: saved.helper_note }));
  }, [put]);

  /** Create (id null) or update an outing; the reply is merged in so the list updates before the next poll. */
  const saveOuting = useCallback(async (id: string | null, input: OutingInput): Promise<Outing> => {
    const base = `${API}/patients/${encodeURIComponent(PATIENT_ID)}/outings`;
    const response = await fetch(id ? `${base}/${id}` : base, {
      method: id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const saved = (await response.json()) as Outing;
    revision.current += 1;
    setData((d) => ({ ...d, outings: id ? d.outings.map((o) => (o.id === id ? saved : o)) : [...d.outings, saved] }));
    return saved;
  }, []);

  /** End, extend or cancel an outing. */
  const outingEvent = useCallback(async (id: string, kind: 'ended' | 'extended' | 'cancelled' | 'departed', minutes = 30) => {
    const response = await fetch(`${API}/patients/${encodeURIComponent(PATIENT_ID)}/outings/${id}/events`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, minutes }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const updated = (await response.json()) as Outing;
    revision.current += 1;
    setData((d) => ({ ...d, outings: d.outings.map((o) => (o.id === id ? updated : o)) }));
  }, []);

  /** "Ask Priya now": sends the next prompt to the companion on LINE when they are connected. */
  const askCompanion = useCallback(async (id: string): Promise<{ delivered: boolean; companion_connected: boolean }> => {
    const response = await fetch(`${API}/patients/${encodeURIComponent(PATIENT_ID)}/outings/${id}/ask`, { method: 'POST' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as { delivered: boolean; companion_connected: boolean };
  }, []);

  return { data, error, loaded, now, acknowledge, saveZones, savePlaces, saveContacts, saveOuting, outingEvent, askCompanion };
}

export const ageSeconds = (iso: string, now: number) => Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
/** Seconds without a reading before the signal counts as lost, in the same time as reading timestamps (more demo seconds when time is sped up). */
export const staleLimitS = () => (isDemoClock() ? DEMO_STALE_AFTER_S : STALE_AFTER_S) * Math.max(1, clockSpeed());
export const isStale = (latest: Location | null, now: number) => !!latest && ageSeconds(latest.timestamp, now) > staleLimitS();

/** Signed metres to a zone's edge: negative inside, positive outside. */
export function edgeDistance(z: ZoneDetail): number {
  if (typeof z.edge_distance_m === 'number') return z.edge_distance_m;
  return z.shape === 'polygon' ? z.distance_m : z.distance_m - z.radius_m;
}

/** The zone the caregiver should hear about: one she is inside, else the nearest. */
export function primaryZone(risk: Risk | null): ZoneDetail | null {
  if (!risk || !risk.zones.length) return null;
  return risk.zones.find((z) => z.state === 'inside') ?? [...risk.zones].sort((a, b) => edgeDistance(a) - edgeDistance(b))[0];
}

/** A rough centre for any zone, as [longitude, latitude]. */
export function zoneCentre(z: Zone): Coordinate {
  if (z.shape === 'polygon') {
    const n = z.points.length;
    return [z.points.reduce((s, p) => s + p[1], 0) / n, z.points.reduce((s, p) => s + p[0], 0) / n];
  }
  return [z.longitude, z.latitude];
}

/** Labelled place within `withinM` metres that the family wants used in alerts. */
export function nearbyPlace(latest: Location | null, places: Place[], withinM = 150): Place | null {
  if (!latest) return null;
  let best: Place | null = null;
  let bestD = withinM;
  for (const p of places) {
    if (!p.use_in_alerts) continue;
    const d = distance([latest.longitude, latest.latitude], [p.longitude, p.latitude]);
    if (d <= bestD) { best = p; bestD = d; }
  }
  return best;
}

export type RouteStep = { location: Location; reading: RouteReading };

/** Replays the simulator's route-deviation rule over the live history (client-side, demo route). */
export function routeSteps(history: Location[]): RouteStep[] {
  let previous: RouteReading | null = null;
  return history.map((location) => {
    const point: Coordinate = [location.longitude, location.latitude];
    previous = assessRoutePoint(previous, point, location.accuracy_m, ROUTE_TOLERANCE_M, PATIENT_ROUTE);
    return { location, reading: previous };
  });
}

export type AlertKind = 'zone' | 'route' | 'signal' | OutingAlertKind;
export type UiAlert = { kind: AlertKind; key: string; since: string; apiAlert?: ApiAlert; distanceM?: number; outing?: Outing };

/** Active alerts, most serious first. Zone exits come from the API; the others are derived here. */
export function activeAlerts(data: Snapshot, now: number, dismissed: Set<string>): UiAlert[] {
  const out: UiAlert[] = [];
  const pending = data.alerts.find((a) => !a.acknowledged_at);
  if (pending) out.push({ kind: 'zone', key: `zone-${pending.id}`, since: pending.timestamp, apiAlert: pending });
  if (data.latest && isStale(data.latest, now)) {
    const key = `signal-${data.latest.id}`;
    if (!dismissed.has(key)) out.push({ kind: 'signal', key, since: data.latest.timestamp });
  }
  const steps = routeSteps(data.history);
  const last = steps.at(-1);
  if (last?.reading.active && data.risk?.geofence_state === 'inside') {
    // `start` keeps the same reference from the first off-route reading of this detour.
    const startIndex = steps.findIndex((s) => s.reading.start === last.reading.start);
    const since = steps[Math.max(0, startIndex)].location.timestamp;
    const key = `route-${since}`;
    if (!dismissed.has(key)) out.push({ kind: 'route', key, since, distanceM: last.reading.distanceM });
  }
  for (const spec of outingAlertSpecs(data.outings)) {
    if (!dismissed.has(spec.key)) out.push({ kind: spec.kind, key: spec.key, since: spec.since, outing: spec.outing });
  }
  return out;
}

/** Zones to draw: the saved ones plus the circle of any outing that is open right now. */
export const mapZones = (d: Snapshot): Zone[] => [
  ...d.zones,
  ...d.outings.filter((o) => o.zone_open).map((o): Zone => ({ shape: 'circle', name: o.place_name, latitude: o.latitude, longitude: o.longitude, radius_m: o.radius_m })),
];

export const clockTime = (iso: string, lang: string) =>
  new Date(iso).toLocaleTimeString(lang === 'th' ? 'th-TH' : 'en-GB', { hour: '2-digit', minute: '2-digit' });

export const mapsUrl = (l: Location) => `https://www.google.com/maps/search/?api=1&query=${l.latitude.toFixed(6)},${l.longitude.toFixed(6)}`;
export const directionsUrl = (l: Location) => `https://www.google.com/maps/dir/?api=1&destination=${l.latitude.toFixed(6)},${l.longitude.toFixed(6)}`;

/** Show place and companion names in the chosen language. Names the family typed themselves are left alone. */
export function localiseData(d: Snapshot, lang: Lang): Snapshot {
  const risk = (r: Risk): Risk => ({ ...r, zones: r.zones.map((z) => localiseZone(z, lang)) });
  const risks = d.risks.map(risk);
  return {
    ...d,
    zones: d.zones.map((z) => localiseZone(z, lang)),
    places: d.places.map((p) => localiseZone(p, lang)),
    risks, risk: risks.at(-1) ?? null,
    outings: d.outings.map((o) => ({ ...o, place_name: localise(o.place_name, lang), companion_name: localise(o.companion_name, lang) })),
  };
}
