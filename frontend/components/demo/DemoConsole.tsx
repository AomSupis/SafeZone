'use client';
// Demo console: a map for steering the simulated patient next to the live caregiver app.
// Needs the API started with SAFEZONE_DEMO=1 so time can be sped up.
import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { PATIENT_ID, PATIENT_TZ } from '../../lib/caregiver/config';
import { apiFetch, apiFetchForm, errorMessage } from '../../lib/api';
import { clockNow, clockSpeed, isDemoClock, syncClock, type ClockInfo } from '../../lib/caregiver/clock';
import type { Outing, OutingInput } from '../../lib/caregiver/outings';
import type { Zone, Risk, Location } from '../../lib/caregiver/data';
import { awayHeading, demoSecondsToHhmmss, idle, metres, offset, startRoute, startWander, step, tickPlan, type Coord, type Mode, type Walker } from '../../lib/demo/engine';
import { fetchRoute } from '../../lib/demo/routing';
import { nextStamp } from '../../lib/demo/stamp';
import { SCENARIOS, dueSteps, type CompanionAction, type Scenario, type Step } from '../../lib/demo/scenarios';
import { seedStories, type SeedApi } from '../../lib/demo/seed';
import { HOME_AT, PEOPLE, PLACES, person, place as placeById, type PersonId } from '../../lib/caregiver/patient';
import { zonedIso, zonedParts } from '../../lib/caregiver/outings';

const HOME: Coord = HOME_AT;
const DESTINATIONS = PLACES.filter((p) => p.id !== 'home');
const SPEEDS = [1, 5, 20, 60];
const TAPS: { action: CompanionAction; label: string }[] = [
  { action: 'depart', label: 'Leaving now' }, { action: 'arrived', label: 'Arrived' }, { action: 'ok', label: 'All fine' },
  { action: 'need_help', label: 'Need help' }, { action: 'cannot_see', label: "Can't see her" }, { action: 'home', label: 'Taking her home' },
];

/** What the phone frame can show: the whole app from its sign-in page, or either side already signed in. */
const PHONE_VIEWS = [
  { id: 'signin', label: 'Sign in', src: '/' },
  { id: 'caregiver', label: 'Caregiver', src: '/caregiver?preview=1' },
  { id: 'patient', label: 'Care receiver', src: '/patient?preview=1' },
] as const;
type PhoneView = (typeof PHONE_VIEWS)[number]['id'];

const EVERYDAY = ['temple', 'friend', 'hospital', 'nok-out'];
const PROBLEMS = ['slips-out', 'wrong-turn', 'signal', 'help', 'fall'];
const STEP_TEXT: Record<string, string> = {
  move: 'Mum sets off', stop: 'Mum stops', wander: 'Mum turns away from the destination', resume: 'Mum heads back on route',
  'signal-off': 'Her phone loses signal', 'signal-on': 'Signal comes back', leave: 'Setting off is tapped in the app',
  fall: 'Her tracker reports a fall (simulated)',
};
/** One scenario step in words, for the progress card. */
function stepText(s: Step, def: Scenario): string {
  if (s.do !== 'tap') return STEP_TEXT[s.do];
  const who = def.companion ? person(def.companion).en : 'The companion';
  return `${who} taps “${TAPS.find((t) => t.action === s.action)?.label ?? s.action}”`;
}

type Dest = { name: string; at: Coord; radius?: number };
type Remote = { zones: Zone[]; outings: Outing[]; risk: Risk | null; latest: Location | null; alerts: number };
type Entry = { id: number; at: number; text: string; tone: 'info' | 'good' | 'warn' | 'bad' };

const circleRing = (c: Coord, r: number): Coord[] => Array.from({ length: 65 }, (_, i) => offset(c, (i % 64) * (360 / 64), r));
const line = (points: Coord[]): GeoJSON.Feature<GeoJSON.LineString> => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points.length > 1 ? points : [] } });

function zoneFeatures(zones: Zone[], outings: Outing[]): GeoJSON.FeatureCollection {
  const rings: { ring: Coord[]; temporary: boolean }[] = zones.map((z) => ({
    ring: z.shape === 'polygon' ? [...z.points.map((p): Coord => [p[1], p[0]]), [z.points[0][1], z.points[0][0]]] : circleRing([z.longitude, z.latitude], z.radius_m),
    temporary: false,
  }));
  for (const o of outings) if (o.zone_open) rings.push({ ring: circleRing([o.longitude, o.latitude], o.radius_m), temporary: true });
  return { type: 'FeatureCollection', features: rings.map((r) => ({ type: 'Feature', properties: { temporary: r.temporary }, geometry: { type: 'Polygon', coordinates: [r.ring] } })) };
}

/** Thin wrapper over the shared API client; errors carry the API's own `detail` text. */
function call<T>(path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET', body?: unknown): Promise<T> {
  return apiFetch<T>(path, { method, body });
}

/** Seed calls go through the shared client (JSON, and multipart for Story posts). */
const SEED_API: SeedApi = {
  getJson: (path) => apiFetch(path),
  postJson: (path, body) => apiFetch(path, { method: 'POST', body }),
  postForm: (path, fields) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    return apiFetchForm(path, form);
  },
};

export default function DemoConsole() {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const patientMarker = useRef<maplibregl.Marker | null>(null);
  const destMarker = useRef<maplibregl.Marker | null>(null);
  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState('');

  const walker = useRef<Walker>(idle(HOME));
  const trail = useRef<Coord[]>([]);
  const lastStamp = useRef(0);
  const ownStamps = useRef<number[]>([]);
  const foreign = useRef(0);
  const signalOff = useRef(false);
  const phoneTaps = useRef(false);
  const modeRef = useRef<Mode>('walk');
  const destRef = useRef<Dest | null>(null);
  const routeRef = useRef<Coord[] | null>(null);
  const outingRef = useRef<Outing | null>(null);
  const scenario = useRef<{ def: Scenario; t0: number; done: number } | null>(null);
  const logId = useRef(0);
  const prev = useRef<{ phases: Record<string, string>; state: string; alerts: number; checkin: Record<string, string>; setup: boolean }>({ phases: {}, state: '', alerts: 0, checkin: {}, setup: false });

  const [position, setPosition] = useState<Coord>(HOME);
  const [mode, setModeState] = useState<Mode>('walk');
  const [dest, setDestState] = useState<Dest | null>(null);
  const [route, setRoute] = useState<{ path: Coord[]; source: 'road' | 'straight' } | null>(null);
  const [moving, setMoving] = useState(false);
  const [signal, setSignal] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [demo, setDemo] = useState<boolean | null>(null);
  const [now, setNow] = useState(() => clockNow());
  const [remote, setRemote] = useState<Remote>({ zones: [], outings: [], risk: null, latest: null, alerts: 0 });
  const [log, setLog] = useState<Entry[]>([]);
  const [busy, setBusy] = useState('');
  const [startsIn, setStartsIn] = useState(10);
  const [who, setWho] = useState<PersonId>('nam');
  const [phone, setPhone] = useState(false);
  const [lineInfo, setLineInfo] = useState<{ token: boolean; secret: boolean; demo_user: boolean; family?: boolean; demo_user_invalid?: boolean } | null>(null);
  const [lasts, setLasts] = useState(90);
  const [running, setRunning] = useState<string | null>(null);
  const [tab, setTab] = useState<'cases' | 'manual'>('cases');
  const [phoneView, setPhoneView] = useState<PhoneView>('caregiver');
  const [phoneOpened, setPhoneOpened] = useState<PhoneView[]>(['caregiver']);
  const [phoneLoads, setPhoneLoads] = useState<Partial<Record<PhoneView, number>>>({});
  const showPhone = (v: PhoneView) => { setPhoneView(v); setPhoneOpened((o) => (o.includes(v) ? o : [...o, v])); };
  const reloadPhone = (v: PhoneView) => setPhoneLoads((l) => ({ ...l, [v]: (l[v] ?? 0) + 1 }));
  const [planTo, setPlanTo] = useState(DESTINATIONS[0].id);
  const [error, setError] = useState('');
  const [otherConsole, setOtherConsole] = useState(false);

  const addLog = useCallback((text: string, tone: Entry['tone'] = 'info') => {
    const id = ++logId.current;
    setLog((l) => [{ id, at: clockNow(), text, tone }, ...l].slice(0, 80));
  }, []);
  const fail = useCallback((e: unknown) => { const m = e instanceof Error ? e.message : 'Something went wrong'; setError(m); addLog(m, 'bad'); }, [addLog]);

  const setDest = (d: Dest | null) => { destRef.current = d; setDestState(d); routeRef.current = null; setRoute(null); };
  const setMode = (m: Mode) => { modeRef.current = m; setModeState(m); };

  const post = useCallback(async (at: Coord, accuracy = 8) => {
    lastStamp.current = nextStamp(clockNow(), lastStamp.current);
    ownStamps.current = [...ownStamps.current, lastStamp.current].slice(-50);
    await call('/locations', 'POST', { patient_id: PATIENT_ID, latitude: at[1], longitude: at[0], timestamp: new Date(lastStamp.current).toISOString(), accuracy_m: accuracy, scenario: 'normal' });
  }, []);

  const place = useCallback(async (at: Coord, send = true) => {
    walker.current = idle(at);
    setMoving(false); setPosition(at);
    trail.current = [...trail.current, at].slice(-2000);
    if (send && !signalOff.current) { try { await post(at); } catch (e) { fail(e); } }
  }, [post, fail]);

  const go = useCallback(async (): Promise<Coord[] | null> => {
    const target = destRef.current;
    if (!target) { setError('Click the map to pin a destination first.'); return null; }
    setError('');
    const from = walker.current.position;
    const result = await fetchRoute(from, target.at, modeRef.current);
    routeRef.current = result.path;
    setRoute(result);
    walker.current = startRoute(from, result.path);
    setMoving(walker.current.kind !== 'idle');
    const length = Math.round(walker.current.kind === 'route' ? walker.current.track.total : 0);
    addLog(`Heading to ${target.name}: ${length} m by ${result.source === 'road' ? 'road' : 'straight line (routing unavailable)'}`, 'info');
    return result.path;
  }, [addLog]);

  const setClock = useCallback(async (next: number) => {
    try {
      const info = await call<ClockInfo>('/demo/clock', 'POST', { speed: next });
      syncClock(info); setSpeed(info.speed);
    } catch (e) { fail(e); }
  }, [fail]);

  const tap = useCallback(async (action: CompanionAction) => {
    const o = outingRef.current;
    if (!o) { setError('Plan an outing first.'); return; }
    try { await call(`/checkin/${o.companion_token}`, 'POST', { action }); addLog(`Companion tapped: ${TAPS.find((t) => t.action === action)?.label ?? action}`, 'info'); }
    catch (e) { fail(e); }
  }, [addLog, fail]);

  /** Home as the safe zone, and the family's named places so the outing form has them. */
  /** Nam (or Nok) taps "setting off now" in the app, for a companion who cannot tap Leaving herself. */
  const leave = useCallback(async () => {
    const o = outingRef.current;
    if (!o) { setError('Plan an outing first.'); return; }
    try { await call(`/patients/${PATIENT_ID}/outings/${o.id}/events`, 'POST', { kind: 'departed' }); addLog('Marked as setting off in the app', 'info'); }
    catch (e) { fail(e); }
  }, [addLog, fail]);

  /** Sends the card the companion would get now (the same as the app's "Ask now") and says what happened. */
  const sendLine = useCallback(async () => {
    const o = outingRef.current;
    if (!o) { setError('Plan an outing first.'); return; }
    try {
      const r = await call<{ kind: string; delivered: boolean; reason: string }>(`/patients/${PATIENT_ID}/outings/${o.id}/ask`, 'POST');
      const card = ({ depart: 'Ready to set off?', arrive: 'Have you arrived?', checkin: 'Is Mum okay?' } as Record<string, string>)[r.kind] ?? r.kind;
      if (r.delivered) addLog(`LINE card sent to ${o.companion_name || 'the companion'}: "${card}". Check your phone.`, 'good');
      else addLog(`LINE card not sent: ${r.reason || 'unknown reason'}`, 'warn');
    } catch (e) { fail(e); }
  }, [addLog, fail]);

  useEffect(() => { call<{ token: boolean; secret: boolean; demo_user: boolean; family?: boolean; demo_user_invalid?: boolean }>(`/demo/line?patient_id=${PATIENT_ID}`).then(setLineInfo).catch(() => setLineInfo(null)); }, []);

  const ensureHomeZone = useCallback(async () => {
    const home = placeById('home');
    await call(`/patients/${PATIENT_ID}/safe-zones`, 'PUT', { zones: [{ name: home.name.en, latitude: home.at[1], longitude: home.at[0], radius_m: home.radius }] });
    await call(`/patients/${PATIENT_ID}/places`, 'PUT', { places: PLACES.map((p) => ({ name: p.name.en, kind: p.kind, latitude: p.at[1], longitude: p.at[0], use_in_alerts: true })) });
  }, []);

  const createOuting = useCallback(async (target: Dest, startMin: number, lengthMin: number, who: PersonId = 'nam', title?: string, travelMin = 30): Promise<Outing> => {
    const start = clockNow() + startMin * 60_000;
    const body: OutingInput = {
      title: title || `Visit: ${target.name}`, place_name: target.name, latitude: target.at[1], longitude: target.at[0], radius_m: target.radius ?? 150,
      start: new Date(start).toISOString(), end: new Date(start + lengthMin * 60_000).toISOString(), repeat: 'once', tz: PATIENT_TZ,
      companion_name: person(who).en, checkin_interval_min: 30, travel_min: travelMin,
    };
    const created = await call<Outing>(`/patients/${PATIENT_ID}/outings`, 'POST', body);
    outingRef.current = created;
    addLog(`Outing planned with ${person(who).en}: ${title || target.name}, starts in ${startMin} min`, 'good');
    return created;
  }, [addLog]);

  /** What Nok has already put in the diary: the weekly temple trip with Nam and a hospital appointment. */
  const seedDiary = useCallback(async () => {
    const day = (date: string, add: number) => new Date(Date.parse(`${date}T00:00:00Z`) + add * 86_400_000).toISOString().slice(0, 10);
    const today = zonedParts(new Date(clockNow()).toISOString(), PATIENT_TZ).date;
    const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
    const next = (target: number) => day(today, ((target - dow + 7) % 7) || 7);
    const temple = placeById('temple'); const hospital = placeById('hospital');
    const make = (title: string, p: typeof temple, date: string, from: string, until: string, repeat: 'once' | 'weekly', who: PersonId, travelMin: number): OutingInput => ({
      title, place_name: p.name.en, latitude: p.at[1], longitude: p.at[0], radius_m: p.radius, start: zonedIso(date, from, PATIENT_TZ), end: zonedIso(date, until, PATIENT_TZ),
      repeat, tz: PATIENT_TZ, companion_name: person(who).en, checkin_interval_min: 30, travel_min: travelMin,
    });
    await call(`/patients/${PATIENT_ID}/outings`, 'POST', make('Saturday merit-making', temple, next(6), '08:00', '10:30', 'weekly', 'nam', 30));
    await call(`/patients/${PATIENT_ID}/outings`, 'POST', make('Doctor appointment', hospital, next(2), '10:00', '12:30', 'once', 'nam', 45));
  }, []);

  /** Shared chats and Story posts, only when none exist yet (Reset does not clear them, so this never duplicates). */
  const seedChatsAndStory = useCallback(async () => {
    try {
      const made = await seedStories(SEED_API, PATIENT_ID);
      if (made.chats || made.posts) addLog(`Seeded ${made.chats} shared chats and ${made.posts} Story posts`, 'info');
    } catch (e) { addLog(`Could not seed chats and Story: ${errorMessage(e)}`, 'warn'); }
  }, [addLog]);

  /** A simulated 'fall_detected' event (possible tracker capability, not confirmed) on the existing alert ladder. */
  const simulateFall = useCallback(async () => {
    setError('');
    try {
      if (!signalOff.current) await post(walker.current.position);  // a fresh reading for the alert to sit on
      const r = await call<{ result: string }>(`/patients/${PATIENT_ID}/health/fall`, 'POST');
      const text: Record<string, string> = { opened: 'Simulated fall: alert opened (LINE mock, then the call)', attached: 'Simulated fall added to the open alert',
        exists: 'Simulated fall: already part of the open alert', debounced: 'Simulated fall ignored: one was raised in the last 10 minutes' };
      addLog(text[r.result] ?? `Simulated fall: ${r.result}`, r.result === 'opened' || r.result === 'attached' ? 'bad' : 'info');
    } catch (e) { fail(e); }
  }, [post, addLog, fail]);

  const resetDemo = useCallback(async () => {
    // B2: the API clock goes back to wall time on reset, so forget the last (sped-up) stamp too.
    lastStamp.current = 0;
    setBusy('reset'); setError('');
    try {
      scenario.current = null; setRunning(null); outingRef.current = null; signalOff.current = false; setSignal(true);
      const info = await call<ClockInfo>('/demo/reset', 'POST', { patient_id: PATIENT_ID });
      syncClock(info); setSpeed(info.speed);
      await ensureHomeZone();
      trail.current = []; setDest(null);
      prev.current = { phases: {}, state: '', alerts: 0, checkin: {}, setup: true };
      setLog([]);
      await place(HOME);
      await seedDiary();
      await seedChatsAndStory();
      addLog("Demo reset. Mum is at home. Saturday temple and a doctor's appointment are in the diary.", 'good');
    } catch (e) { fail(e); } finally { setBusy(''); }
  }, [ensureHomeZone, place, seedDiary, seedChatsAndStory, addLog, fail]);

  const runScenario = useCallback(async (def: Scenario) => {
    setBusy('scenario'); setError('');
    try {
      await resetDemo();
      const p = placeById(def.placeId);
      const target: Dest = { name: p.name.en, at: p.at, radius: p.radius };
      setDest(target);
      const info = await call<ClockInfo>('/demo/clock', 'POST', { speed: def.speed });
      syncClock(info); setSpeed(info.speed);
      setMode(def.mode);
      const result = await fetchRoute(HOME, target.at, def.mode);
      routeRef.current = result.path; setRoute(result);
      if (def.companion) await createOuting(target, def.startsInMin, def.lastsMin, def.companion, def.outingTitle, def.travelMin);
      scenario.current = { def, t0: clockNow(), done: 0 };
      setRunning(def.id);
      addLog(`Scenario started: ${def.title} at ${def.speed}x`, 'good');
    } catch (e) { fail(e); } finally { setBusy(''); }
  }, [resetDemo, createOuting, addLog, fail]);

  const stopScenario = () => { scenario.current = null; setRunning(null); addLog('Scenario stopped', 'info'); };

  // ---- Map ------------------------------------------------------------------------------------
  useEffect(() => {
    if (!host.current) return;
    const m = new maplibregl.Map({ container: host.current, style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json', center: HOME, zoom: 14.6 });
    map.current = m;
    m.addControl(new maplibregl.NavigationControl(), 'top-right');
    m.doubleClickZoom.disable();
    m.on('error', () => setMapError('Some map tiles could not load. The controls still work.'));
    m.on('load', () => {
      m.addSource('zones', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'zones-fill', type: 'fill', source: 'zones', paint: { 'fill-color': ['case', ['get', 'temporary'], '#6B3F69', '#0e886e'], 'fill-opacity': 0.09 } });
      m.addLayer({ id: 'zones-edge', type: 'line', source: 'zones', paint: { 'line-color': ['case', ['get', 'temporary'], '#6B3F69', '#2d947d'], 'line-width': 2, 'line-dasharray': [4, 3] } });
      for (const id of ['route', 'trail']) m.addSource(id, { type: 'geojson', data: line([]) });
      m.addLayer({ id: 'route-line', type: 'line', source: 'route', paint: { 'line-color': '#6B3F69', 'line-width': 4, 'line-opacity': 0.5, 'line-dasharray': [2, 1.5] } });
      m.addLayer({ id: 'trail-line', type: 'line', source: 'trail', paint: { 'line-color': '#087f5b', 'line-width': 4 } });
      setReady(true);
    });
    const home = document.createElement('div'); home.className = 'dm-home'; home.textContent = 'H'; home.setAttribute('aria-label', 'Home');
    new maplibregl.Marker({ element: home }).setLngLat(HOME).addTo(m);
    const patient = document.createElement('div'); patient.className = 'dm-patient'; patient.textContent = 'M'; patient.title = 'Drag to move Mum';
    const pm = new maplibregl.Marker({ element: patient, draggable: true }).setLngLat(HOME).addTo(m);
    pm.on('dragend', () => { const p = pm.getLngLat(); void place([p.lng, p.lat]); addLog('Mum moved by hand', 'info'); });
    patientMarker.current = pm;
    m.on('click', (e) => {
      const at: Coord = [e.lngLat.lng, e.lngLat.lat];
      const near = DESTINATIONS.find((p) => metres(p.at, at) < 80);
      setDest(near ? { name: near.name.en, at: near.at, radius: near.radius } : { name: 'Pinned place', at });
    });
    return () => { destMarker.current?.remove(); pm.remove(); m.remove(); map.current = null; patientMarker.current = null; destMarker.current = null; };
    // The map is built once; place and addLog are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { patientMarker.current?.setLngLat(position); }, [position]);
  useEffect(() => {
    const m = map.current; if (!m) return;
    if (!dest) { destMarker.current?.remove(); destMarker.current = null; return; }
    if (!destMarker.current) destMarker.current = new maplibregl.Marker({ color: '#6B3F69' }).setLngLat(dest.at).addTo(m);
    else destMarker.current.setLngLat(dest.at);
  }, [dest]);
  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    (m.getSource('route') as maplibregl.GeoJSONSource).setData(line(route?.path ?? []));
  }, [route, ready]);
  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    (m.getSource('zones') as maplibregl.GeoJSONSource).setData(zoneFeatures(remote.zones, remote.outings));
  }, [remote.zones, remote.outings, ready]);
  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    (m.getSource('trail') as maplibregl.GeoJSONSource).setData(line(trail.current));
  }, [position, ready]);

  // ---- Polling the API (same data the caregiver app sees) ------------------------------------
  useEffect(() => {
    let active = true; let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const sentAt = Date.now();
        const [info, zones, history, risk, alerts, outings] = await Promise.all([
          call<ClockInfo>('/demo/clock'),
          call<{ zones: Zone[] }>(`/patients/${PATIENT_ID}/safe-zones`),
          call<Location[]>(`/patients/${PATIENT_ID}/history?limit=1`),
          call<Risk[]>(`/patients/${PATIENT_ID}/risk/history?limit=1`),
          call<{ id: number; acknowledged_at: string | null }[]>(`/patients/${PATIENT_ID}/alerts?limit=100`),
          call<{ outings: Outing[] }>(`/patients/${PATIENT_ID}/outings`),
        ]);
        if (!active) return;
        syncClock(info, (sentAt + Date.now()) / 2); setSpeed(info.speed); setDemo(info.enabled);
        const latest = history.at(-1) ?? null; const lastRisk = risk.at(-1) ?? null;
        // Another open console posts its own Mum, so readings flip between two places and every flip raises an alert.
        if (latest && ownStamps.current.length) {
          foreign.current = ownStamps.current.includes(Date.parse(latest.timestamp)) ? 0 : foreign.current + 1;
          setOtherConsole(foreign.current >= 3);
        }
        const open = alerts.filter((a) => !a.acknowledged_at).length;
        setRemote({ zones: zones.zones, outings: outings.outings, risk: lastRisk, latest, alerts: open });
        const live = outings.outings.find((o) => ['starting', 'at_destination', 'travelling', 'not_arrived', 'overdue'].includes(o.phase)) ?? outings.outings.find((o) => o.phase === 'upcoming') ?? null;
        if (live) outingRef.current = live;
        // First run: make sure there is a home zone and a reading, and put the marker where she is.
        if (!prev.current.setup && info.enabled) {
          prev.current.setup = true;
          if (zones.zones.length === 0) { await ensureHomeZone(); await seedDiary(); }
          await seedChatsAndStory();
          if (latest) { walker.current = idle([latest.longitude, latest.latitude]); setPosition([latest.longitude, latest.latitude]); } else await place(HOME);
        }
        // Event log from changes
        const p = prev.current;
        for (const o of outings.outings) {
          if (p.phases[o.id] && p.phases[o.id] !== o.phase) addLog(`Outing is now "${o.phase.replace('_', ' ')}"`, o.phase === 'not_arrived' || o.phase === 'overdue' ? 'bad' : 'info');
          p.phases[o.id] = o.phase;
          const c = o.checkin?.status ?? '';
          if (p.checkin[o.id] !== undefined && p.checkin[o.id] !== c && c) addLog(`Check-in is ${c}`, c === 'missed' ? 'bad' : c === 'due' ? 'warn' : 'info');
          p.checkin[o.id] = c;
        }
        const state = lastRisk ? `${lastRisk.geofence_state}${lastRisk.paused ? ' paused' : ''}` : '';
        if (p.state && state && p.state !== state) addLog(lastRisk?.paused ? `Zone: ${lastRisk.geofence_state} (exit alert paused while travelling)` : `Zone: ${lastRisk?.geofence_state}`, lastRisk?.geofence_state === 'outside' && !lastRisk.paused ? 'bad' : 'info');
        if (state) p.state = state;
        if (open > p.alerts) addLog('Alert raised in the caregiver app', 'bad');
        p.alerts = open;
        setError((e) => (e.startsWith('Cannot reach') ? '' : e));
      } catch (e) {
        if (active) { setError(errorMessage(e)); }
      } finally { if (active) timer = setTimeout(poll, 2000); }
    }
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [addLog, ensureHomeZone, seedDiary, seedChatsAndStory, place]);

  // ---- Movement and scenario loop -------------------------------------------------------------
  useEffect(() => {
    let stop = false; let timer: ReturnType<typeof setTimeout>;
    async function loop() {
      let wait = 1000;
      try {
        const live = isDemoClock() && clockSpeed() > 0;
        if (live) {
          const w = walker.current;
          const plan = tickPlan(modeRef.current, clockSpeed());
          if (w.kind !== 'idle' && plan) {
            const next = step(w, plan.metres);
            walker.current = next.walker; setPosition(next.walker.position);
            trail.current = [...trail.current, next.walker.position].slice(-2000);
            wait = plan.intervalMs;
            if (!signalOff.current) await post(next.walker.position);
            if (next.arrived) { setMoving(false); addLog(`Mum reached ${destRef.current?.name ?? 'the destination'}`, 'good'); }
          } else if (!signalOff.current) {
            await post(w.position);
          }
          const run = scenario.current;
          if (run) {
            const elapsed = (clockNow() - run.t0) / 60_000;
            for (const s of dueSteps(run.def, elapsed, run.done)) {
              run.done += 1;
              if (s.do === 'tap') { if (phoneTaps.current) addLog(`Waiting for the companion to tap on LINE (${TAPS.find((t) => t.action === s.action)?.label ?? s.action})`, 'info'); else await tap(s.action); }
              else if (s.do === 'leave') await leave();
              else if (s.do === 'move') { const path = routeRef.current; if (path) { walker.current = startRoute(walker.current.position, path); setMoving(true); addLog('Mum sets off', 'info'); } }
              else if (s.do === 'stop') { walker.current = idle(walker.current.position); setMoving(false); addLog('Mum stops walking', 'warn'); }
              else if (s.do === 'wander') { const d = destRef.current; walker.current = startWander(walker.current.position, d ? awayHeading(walker.current.position, d.at) : 90); setMoving(true); addLog('Mum turns away from the destination', 'warn'); }
              else if (s.do === 'resume') await go();
              else if (s.do === 'signal-off') { signalOff.current = true; setSignal(false); addLog('Signal lost', 'warn'); }
              else if (s.do === 'signal-on') { signalOff.current = false; setSignal(true); addLog('Signal back', 'good'); }
              else if (s.do === 'fall') await simulateFall();
            }
          }
        }
      } catch (e) { fail(e); wait = 2000; }
      if (!stop) timer = setTimeout(loop, wait);
    }
    timer = setTimeout(loop, 500);
    return () => { stop = true; clearTimeout(timer); };
  }, [post, tap, leave, go, simulateFall, addLog, fail]);

  useEffect(() => { const i = setInterval(() => setNow(clockNow()), 250); return () => clearInterval(i); }, []);

  // ---- View -----------------------------------------------------------------------------------
  const outing = remote.outings.find((o) => ['starting', 'at_destination', 'travelling', 'not_arrived', 'overdue'].includes(o.phase)) ?? remote.outings.find((o) => o.phase === 'upcoming') ?? null;
  const distanceLeft = walker.current.kind === 'route' ? Math.max(0, Math.round(walker.current.track.total - walker.current.along)) : dest ? Math.round(metres(position, dest.at)) : null;
  const disabled = demo === false;
  const run = scenario.current;
  const runSteps = run ? [...run.def.steps].sort((a, b) => a.atMin - b.atMin) : [];
  const nextStep = run ? runSteps[run.done] : undefined;
  const lineOk = !!lineInfo && lineInfo.token && lineInfo.secret && lineInfo.demo_user;
  const goTo = (p: { name: string; at: Coord; radius?: number }) => { setDest(p); void go(); };
  const status = `${moving ? 'Moving' : 'Standing still'} · ${signal ? 'signal good' : 'signal lost'}${distanceLeft !== null && dest ? ` · ${distanceLeft} m to ${dest.name}` : ''}`;

  const caseList = (title: string, ids: string[]) => (
    <div className="dm-group">
      <h3>{title}</h3>
      <ul className="dm-scenarios">
        {SCENARIOS.filter((s) => ids.includes(s.id)).map((s) => (
          <li key={s.id} className={running === s.id ? 'on' : ''}>
            <div><strong>{s.title}</strong><span>{s.blurb}</span></div>
            <button className={running === s.id ? '' : 'primary'} disabled={disabled || busy !== ''} onClick={() => void runScenario(s)}>{running === s.id ? 'Restart' : 'Run'}</button>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div className="dm">
      <aside className="dm-side">
        <header className="dm-bar">
          <div className="dm-bar-top">
            <p className="dm-clock" suppressHydrationWarning>{demo === null ? '--:--:--' : demoSecondsToHhmmss(now, PATIENT_TZ)}</p>
            <div className="dm-seg" role="group" aria-label="Time speed">
              {SPEEDS.map((s) => <button key={s} disabled={disabled} className={speed === s ? 'on' : ''} onClick={() => void setClock(s)}>{s}×</button>)}
              <button disabled={disabled} className={speed === 0 ? 'on' : ''} onClick={() => void setClock(0)} aria-label="Pause">❚❚</button>
            </div>
          </div>
          <div className="dm-bar-bottom">
            <button className="dm-small" disabled={disabled || busy !== ''} onClick={() => void resetDemo()}>{busy === 'reset' ? 'Resetting…' : 'Reset'}</button>
            <details className="dm-line">
              <summary className={lineOk ? 'ok' : 'warn'}>LINE {lineOk ? 'ready' : 'needs setup'}</summary>
              {lineInfo ? <p>Token {lineInfo.token ? 'set' : 'MISSING'} · secret {lineInfo.secret ? 'set' : 'MISSING'} · your LINE {lineInfo.demo_user ? 'linked' : 'MISSING (send “join CODE” from your phone)'} · family notices {lineInfo.family ? 'on' : 'off'}{lineInfo.demo_user_invalid ? '. SAFEZONE_DEMO_LINE_USER_ID is not a LINE user ID (U + 32 characters), so it is ignored.' : ''}</p> : <p>Can’t read the API’s LINE settings.</p>}
              <label className="dm-check"><input type="checkbox" checked={phone} onChange={(e) => { setPhone(e.target.checked); phoneTaps.current = e.target.checked; }} /> I’ll tap on my phone (scenarios skip their taps)</label>
            </details>
            <a href="/caregiver?preview=1" target="_blank" rel="noreferrer" className="dm-link">Caregiver app ↗</a>
          </div>
          {demo === false && <p className="dm-warn" role="alert">Demo mode is off. Start it with <code>./scripts/demo.sh</code>.</p>}
          {otherConsole && <p className="dm-warn" role="alert">Another demo console is also moving Mum (another tab or browser). Close it, or readings jump between two places and raise an alert each time.</p>}
          {error && <p className="dm-warn" role="alert">{error} <button className="dm-x" onClick={() => setError('')} aria-label="Dismiss">×</button></p>}
          <div className="dm-tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'cases'} className={tab === 'cases' ? 'on' : ''} onClick={() => setTab('cases')}>Test cases</button>
            <button role="tab" aria-selected={tab === 'manual'} className={tab === 'manual' ? 'on' : ''} onClick={() => setTab('manual')}>Manual</button>
          </div>
        </header>

        <div className="dm-body">
          {tab === 'cases' && <>
            {run && (
              <div className="dm-running" aria-live="polite">
                <div className="dm-running-head"><strong>{run.def.title}</strong><button className="dm-small" onClick={stopScenario}>Stop</button></div>
                <div className="dm-progress"><i style={{ width: `${runSteps.length ? (run.done / runSteps.length) * 100 : 100}%` }} /></div>
                <p className="dm-meta">{nextStep ? <>Next at {demoSecondsToHhmmss(run.t0 + nextStep.atMin * 60_000, PATIENT_TZ).slice(0, 5)}: {stepText(nextStep, run.def)}</> : 'All steps done. Watch the caregiver app.'}</p>
                <p className="dm-meta">{run.def.companion && outing ? `${outing.title}: ${outing.phase.replace('_', ' ')}${outing.checkin ? ` · check-in ${outing.checkin.status}` : ''} · ${status}` : status}</p>
              </div>
            )}
            {caseList('Everyday outings', EVERYDAY)}
            {caseList('When things go wrong', PROBLEMS)}
          </>}

          {tab === 'manual' && <>
            <section>
              <div className="dm-head"><h2>Mum</h2>
                <div className="dm-seg" role="group" aria-label="How she travels">
                  <button className={mode === 'walk' ? 'on' : ''} onClick={() => setMode('walk')}>Walking</button>
                  <button className={mode === 'car' ? 'on' : ''} onClick={() => setMode('car')}>Car</button>
                </div>
              </div>
              <p className="dm-meta">{status}</p>
              <ul className="dm-places">
                {[{ id: 'home', name: { en: 'Home' }, at: HOME, radius: undefined as number | undefined }, ...DESTINATIONS].map((p) => (
                  <li key={p.id} className={dest?.name === p.name.en ? 'on' : ''}>
                    <span>{p.name.en}</span>
                    <button className="dm-small" disabled={disabled} onClick={() => { void place(p.at); addLog(`Mum placed at ${p.name.en}`, 'info'); }}>Put her here</button>
                    <button className="dm-small" disabled={disabled} onClick={() => goTo({ name: p.name.en, at: p.at, radius: p.radius })}>{mode === 'car' ? 'Drive here' : 'Walk here'}</button>
                  </li>
                ))}
              </ul>
              <div className="dm-row">
                <button disabled={disabled || !moving} onClick={() => { walker.current = idle(walker.current.position); setMoving(false); addLog('Mum stops', 'warn'); }}>Stop</button>
                <button disabled={disabled} onClick={() => { const d = destRef.current; walker.current = startWander(walker.current.position, d ? awayHeading(walker.current.position, d.at) : 90); setMoving(true); addLog('Mum turns away from the destination', 'warn'); }}>Wander off</button>
                <button disabled={disabled} className={!signal ? 'on' : ''} onClick={() => { signalOff.current = !signalOff.current; setSignal(!signalOff.current); addLog(signalOff.current ? 'Signal lost' : 'Signal back', signalOff.current ? 'warn' : 'good'); }}>{signal ? 'Lose signal' : 'Restore signal'}</button>
                <button disabled={disabled} title="Fall detection is a possible tracker capability, not confirmed" onClick={() => void simulateFall()}>Simulate fall</button>
              </div>
              <p className="dm-hint">Or drag the M marker, and click the map to pin any destination.</p>
            </section>

            <section>
              <h2>Outing</h2>
              <div className="dm-fields">
                <label>To<select value={planTo} onChange={(e) => setPlanTo(e.target.value)}>{DESTINATIONS.map((p) => <option key={p.id} value={p.id}>{p.name.en}</option>)}</select></label>
                <label>With<select value={who} onChange={(e) => setWho(e.target.value as PersonId)}>{PEOPLE.map((p) => <option key={p.id} value={p.id}>{p.name.en}{p.id === 'nok' ? ' (Nok)' : p.id === 'nam' ? ' (app)' : ' (LINE)'}</option>)}</select></label>
                <label>Starts in (min)<input type="number" min={0} max={600} value={startsIn} onChange={(e) => setStartsIn(Math.max(0, Number(e.target.value) || 0))} /></label>
                <label>Lasts (min)<input type="number" min={15} max={1440} value={lasts} onChange={(e) => setLasts(Math.max(15, Number(e.target.value) || 15))} /></label>
              </div>
              <button className="primary full" disabled={disabled || busy !== ''} onClick={() => { const p = placeById(planTo); const d = { name: p.name.en, at: p.at, radius: p.radius }; setDest(d); createOuting(d, startsIn, lasts, who).catch(fail); }}>Plan outing</button>
              <p className="dm-meta">{outing ? `${outing.title} with ${outing.companion_name}: ${outing.phase.replace('_', ' ')}${outing.checkin ? ` · check-in ${outing.checkin.status}` : ''}` : 'No outing planned'}</p>
            </section>

            <section>
              <h2>{outing ? `${outing.companion_name || 'Companion'} taps` : 'Companion taps'}</h2>
              <button className="primary full" disabled={disabled || !outing} onClick={() => void sendLine()}>Send LINE prompt to my phone</button>
              <div className="dm-row wrap">
                <button disabled={disabled || !outing} onClick={() => void leave()} title="Starts the travel pause from the app">Setting off (app)</button>
                {TAPS.map((t) => <button key={t.action} disabled={disabled || !outing} className={t.action === 'need_help' || t.action === 'cannot_see' ? 'danger' : ''} onClick={() => void tap(t.action)}>{t.label}</button>)}
              </div>
            </section>
          </>}
        </div>

        <section className="dm-logbox">
          <div className="dm-head"><h2>What happened</h2>{log.length > 0 && <button className="dm-small" onClick={() => setLog([])}>Clear</button>}</div>
          {log.length === 0 ? <p className="dm-hint">Run a test case and events appear here.</p> : (
            <ol className="dm-log" aria-live="polite">
              {log.map((e) => <li key={e.id} className={e.tone}><time>{demoSecondsToHhmmss(e.at, PATIENT_TZ).slice(0, 5)}</time>{e.text}</li>)}
            </ol>
          )}
        </section>
      </aside>

      <div className="dm-map">
        <div ref={host} className="dm-canvas" />
        {mapError && <p className="dm-maperr">{mapError}</p>}
        <p className="dm-legend"><i className="z" />Safe zone <i className="o" />Outing zone <i className="r" />Planned route <i className="t" />Where she has been</p>
      </div>

      <section className="dm-phone" aria-label="The app">
        <div className="dm-seg dm-phone-seg" role="tablist" aria-label="Which app the phone shows">
          {PHONE_VIEWS.map((v) => <button key={v.id} role="tab" aria-selected={phoneView === v.id} className={phoneView === v.id ? 'on' : ''} onClick={() => showPhone(v.id)}>{v.label}</button>)}
          <button className="dm-phone-reload" onClick={() => reloadPhone(phoneView)} aria-label="Start this app again from its first screen" title="Start again">↻</button>
        </div>
        {/* Each app keeps its place while another is shown; one is loaded the first time it is picked. */}
        {PHONE_VIEWS.filter((v) => phoneOpened.includes(v.id)).map((v) => (
          <iframe key={`${v.id}-${phoneLoads[v.id] ?? 0}`} src={v.src} title={v.label} hidden={phoneView !== v.id} />
        ))}
      </section>
    </div>
  );
}
