// Plays a demo scenario against a running API without a browser, to check the whole chain.
// Usage: SAFEZONE_DEMO=1 uvicorn backend.main:app, then
//   node --experimental-strip-types scripts/demo-headless.mjs <scenario-id> [speed] [api-url]
import {startRoute, startWander, step, idle, tickPlan, awayHeading, offset} from '../lib/demo/engine.ts';
import {SCENARIOS, dueSteps} from '../lib/demo/scenarios.ts';
import {clockNow, clockSpeed, syncClock} from '../lib/caregiver/clock.ts';
import {HOME_AT, place, person} from '../lib/caregiver/patient.ts';

const [id = 'temple', speedArg, apiArg] = process.argv.slice(2);
const API = apiArg || 'http://127.0.0.1:8000';
const P = 'patient_001';
const HOME = HOME_AT;
const def = SCENARIOS.find((s) => s.id === id);
if (!def) { console.error('Unknown scenario. Choose from:', SCENARIOS.map((s) => s.id).join(', ')); process.exit(1); }
const speed = Number(speedArg) || def.speed;
const target = place(def.placeId);
const DEST = target.at;

const call = async (path, method = 'GET', body) => {
  const r = await fetch(API + path, {method, headers: body ? {'Content-Type': 'application/json'} : undefined, body: body ? JSON.stringify(body) : undefined});
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
  return r.json();
};
const sync = async () => { const t = Date.now(); syncClock(await call('/demo/clock'), (t + Date.now()) / 2); };

await call('/demo/reset', 'POST', {patient_id: P});
await call(`/patients/${P}/safe-zones`, 'PUT', {zones: [{name: 'Home', latitude: HOME[1], longitude: HOME[0], radius_m: place('home').radius}]});
syncClock(await call('/demo/clock', 'POST', {speed}));
let walker = idle(HOME);
let stamp = 0;
const post = async (at) => { stamp = Math.max(clockNow(), stamp + 1); await call('/locations', 'POST', {patient_id: P, latitude: at[1], longitude: at[0], timestamp: new Date(stamp).toISOString(), accuracy_m: 8, scenario: 'normal'}); };
await post(HOME);
const start = clockNow() + def.startsInMin * 60_000;
const outing = def.companion ? await call(`/patients/${P}/outings`, 'POST', {
  title: def.outingTitle, place_name: target.name.en, latitude: DEST[1], longitude: DEST[0], radius_m: target.radius, start: new Date(start).toISOString(),
  end: new Date(start + def.lastsMin * 60_000).toISOString(), repeat: 'once', tz: 'Asia/Bangkok', companion_name: person(def.companion).en,
  checkin_interval_min: 30, travel_min: def.travelMin ?? 30}) : null;
const names = {depart: 'depart', arrived: 'arrived', ok: 'ok', need_help: 'need_help', cannot_see: 'cannot_see', home: 'home'};
const t0 = clockNow();
let done = 0, off = false, lastPhase = '', lastState = '';
const seen = new Set();
const endAt = t0 + (def.startsInMin + def.lastsMin + 45) * 60_000;
const mode = def.mode;
while (clockNow() < endAt) {
  const plan = tickPlan(mode, clockSpeed());
  if (walker.kind !== 'idle') { const r = step(walker, plan.metres); walker = r.walker; if (!off) await post(walker.position); }
  else if (!off) await post(walker.position);
  for (const s of dueSteps(def, (clockNow() - t0) / 60_000, done)) {
    done++;
    if (s.do === 'tap') await call(`/checkin/${outing.companion_token}`, 'POST', {action: names[s.action]});
    else if (s.do === 'leave') await call(`/patients/${P}/outings/${outing.id}/events`, 'POST', {kind: 'departed'});
    else if (s.do === 'move') walker = startRoute(walker.position, [DEST]);
    else if (s.do === 'stop') walker = idle(walker.position);
    else if (s.do === 'wander') walker = startWander(walker.position, awayHeading(walker.position, DEST));
    else if (s.do === 'signal-off') off = true;
    else if (s.do === 'signal-on') off = false;
  }
  const o = (await call(`/patients/${P}/outings`)).outings[0] ?? {phase: 'no outing', checkin: null, help: null};
  const risk = await call(`/patients/${P}/risk`);
  const label = `${o.phase}${o.checkin ? '/' + o.checkin.status : ''}${o.help ? '/' + o.help : ''}`;
  const state = `${risk.geofence_state}${risk.paused ? '(paused)' : ''}`;
  if (label !== lastPhase || state !== lastState) console.log(new Date(clockNow()).toISOString().slice(11, 19), label.padEnd(30), state);
  seen.add(label); lastPhase = label; lastState = state;
  await new Promise((r) => setTimeout(r, plan.intervalMs));
}
const alerts = await call(`/patients/${P}/alerts`);
console.log('zone alerts raised:', alerts.length);
console.log('phases seen:', [...seen].join(' | '));
