import {test} from 'node:test';
import assert from 'node:assert/strict';
import {metres, makeTrack, pointAt, tickPlan, startRoute, startWander, step, idle, offset, awayHeading, MAX_STEP_M} from '../lib/demo/engine.ts';
import {SCENARIOS, dueSteps} from '../lib/demo/scenarios.ts';
import {readFileSync} from 'node:fs';
import {clockNow, clockSpeed, gapSpeed, syncClock} from '../lib/caregiver/clock.ts';
import {HOME_AT, PLACES, USUAL_ROUTE, PEOPLE, localise, place} from '../lib/caregiver/patient.ts';
import {assessRoutePoint} from '../lib/simulator.ts';

const A = HOME_AT;
const B = offset(A, 0, 1200);

test('offset and metres agree', () => {
  assert.ok(Math.abs(metres(A, B) - 1200) < 1);
  assert.ok(Math.abs(metres(A, offset(A, 137, 500)) - 500) < 1);
});

test('track interpolation', () => {
  const t = makeTrack([A, offset(A, 0, 100), offset(offset(A, 0, 100), 90, 100)]);
  assert.ok(Math.abs(t.total - 200) < 1);
  assert.ok(Math.abs(metres(A, pointAt(t, 50)) - 50) < 0.5);
  assert.deepEqual(pointAt(t, -5), A);
  assert.deepEqual(pointAt(t, 999), t.points[2]);
});

test('tick plan never steps further than the cap and freezes at speed 0', () => {
  for (const mode of ['walk', 'car']) for (const speed of [1, 5, 20, 60]) {
    const p = tickPlan(mode, speed);
    assert.ok(p.metres <= MAX_STEP_M + 1, `${mode} ${speed}: ${p.metres}`);
    assert.ok(p.intervalMs >= 200 && p.intervalMs <= 1000);
    // demo seconds per tick matches the distance moved
    assert.ok(Math.abs(p.metres - (mode === 'walk' ? 1.3 : 8) * p.demoSeconds) < 1e-6);
  }
  assert.equal(tickPlan('walk', 0), null);
});

test('walker follows a route and reports arrival once', () => {
  let w = startRoute(A, [B]);
  let arrivals = 0;
  for (let i = 0; i < 100; i++) { const r = step(w, 20); w = r.walker; arrivals += r.arrived ? 1 : 0; }
  assert.equal(arrivals, 1);
  assert.equal(w.kind, 'idle');
  assert.ok(metres(w.position, B) < 1);
  assert.equal(step(w, 20).arrived, false);
});

test('route with the start already on the path does not double the first point', () => {
  const w = startRoute(A, [A, B]);
  assert.equal(w.track.points.length, 2);
  assert.equal(startRoute(A, [A]).kind, 'idle');
});

test('wander heads away from the destination', () => {
  const heading = awayHeading(A, B);
  let w = startWander(A, heading);
  for (let i = 0; i < 10; i++) w = step(w, 50).walker;
  assert.ok(Math.abs(metres(A, w.position) - 500) < 1);
  assert.ok(metres(w.position, B) > metres(A, B));      // further from the destination than the start
  assert.equal(step(idle(A), 10).walker.position, A);
});

test('scenario steps come due in order and only once', () => {
  const s = SCENARIOS.find((x) => x.id === 'temple');
  assert.deepEqual(dueSteps(s, 4, 0), []);
  const first = dueSteps(s, 5, 0);
  assert.equal(first.length, 2);                       // Nam taps Leaving and she sets off at minute 5
  assert.equal(dueSteps(s, 5, first.length).length, 0);
  assert.equal(dueSteps(s, 1000, 0).length, s.steps.length);
  for (const sc of SCENARIOS) {
    assert.ok(sc.steps.every((x, i, all) => i === 0 || all[i - 1].atMin <= x.atMin), sc.id);
    assert.ok(sc.steps.at(-1).atMin < sc.startsInMin + sc.lastsMin + 30, sc.id);
  }
});

test('clock follows the demo speed and falls back to wall time', () => {
  syncClock(null, 1000);
  assert.equal(clockNow(5000), 5000);
  assert.equal(clockSpeed(), 1);
  syncClock({enabled: true, now: '2026-11-29T12:00:00.000Z', speed: 60}, 10_000);
  const base = Date.parse('2026-11-29T12:00:00.000Z');
  assert.equal(clockNow(10_000), base);
  assert.equal(clockNow(11_000), base + 60_000);
  assert.equal(clockSpeed(), 60);
  syncClock({enabled: false, now: '2026-11-29T12:00:00.000Z', speed: 60}, 10_000);
  assert.equal(clockNow(12_000), 12_000);
});

test('a paused clock keeps the last running speed for the lost-signal limit and does not age the last fix', () => {
  syncClock(null, 1000);
  assert.equal(gapSpeed(), 1);
  syncClock({enabled: true, now: '2026-11-29T12:00:00.000Z', speed: 20, last_speed: 20}, 10_000);
  assert.equal(gapSpeed(), 20);
  syncClock({enabled: true, now: '2026-11-29T12:00:00.000Z', speed: 0, last_speed: 20}, 10_000);
  assert.equal(clockSpeed(), 0);
  assert.equal(gapSpeed(), 20);                        // staleLimitS stays 8 s x 20, not 8 s
  assert.equal(clockNow(70_000), Date.parse('2026-11-29T12:00:00.000Z'));  // frozen: the last fix does not get older
  syncClock({enabled: true, now: '2026-11-29T12:00:00.000Z', speed: 0}, 10_000);  // older API without last_speed
  assert.equal(gapSpeed(), 20);
  syncClock({enabled: true, now: '2026-11-29T12:00:00.000Z', speed: 1, last_speed: 1}, 10_000);
  assert.equal(gapSpeed(), 1);
  syncClock(null, 1000);
  const data = readFileSync(new URL('../lib/caregiver/data.ts', import.meta.url), 'utf8');
  assert.match(data, /staleLimitS = \(\) => .*Math\.max\(1, gapSpeed\(\)\)/);
});

test('the household is laid out as agreed', () => {
  const home = place('home'), friend = place('friend');
  const route = makeTrack(USUAL_ROUTE);
  assert.ok(route.total > 1050 && route.total < 1250, `usual route is ${Math.round(route.total)} m`);
  const minutes = route.total / 1.3 / 60;
  assert.ok(minutes > 13 && minutes < 17, `${minutes.toFixed(1)} min on foot to the friend's house`);
  assert.ok(metres(USUAL_ROUTE[0], home.at) < 30 && metres(USUAL_ROUTE.at(-1), friend.at) < 30);
  // every destination is outside the home zone, so leaving for it needs the travel pause
  for (const p of PLACES.filter((x) => x.id !== 'home')) assert.ok(metres(home.at, p.at) > home.radius + p.radius, p.id);
  // everything is in the Kanchanaburi town area, the hospital is the furthest
  assert.ok(PLACES.every((p) => metres(home.at, p.at) < 4000));
  assert.ok(metres(home.at, place('hospital').at) > 2000);          // 2.3 km straight, 2.9 km by road
});

test('names switch language, and unknown names are left alone', () => {
  assert.equal(localise('Home', 'th'), 'บ้าน');
  assert.equal(localise('บ้าน', 'en'), 'Home');
  assert.equal(localise('Nam', 'th'), 'น้ำ');
  assert.equal(localise("Aunt Lek's shop", 'th'), "Aunt Lek's shop");
  assert.ok(PEOPLE.some((p) => p.id === 'grandkids' && p.name.th === 'หลานๆ'));
});

test('walking the usual route to the friend is not a detour', () => {
  let reading = null;
  for (let d = 0; d <= makeTrack(USUAL_ROUTE).total; d += 10) reading = assessRoutePoint(reading, pointAt(makeTrack(USUAL_ROUTE), d), 8, 60, USUAL_ROUTE);
  assert.equal(reading.active, false);
  // heading for the temple is off that route
  let off = null;
  for (let i = 0; i < 6; i++) off = assessRoutePoint(off, offset(place('temple').at, 0, i * 5), 8, 60, USUAL_ROUTE);
  assert.equal(off.active, true);
});

test('each scenario points at a real place and a real person', () => {
  for (const sc of SCENARIOS) {
    assert.ok(PLACES.some((p) => p.id === sc.placeId), sc.id);
    assert.ok(sc.companion === null || PEOPLE.some((p) => p.id === sc.companion), sc.id);
    if (sc.companion === null) assert.equal(sc.lastsMin, 0, sc.id);
  }
});

test('the demo phone shows the whole app: sign-in page, caregiver and care receiver', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const console_ = read('../components/demo/DemoConsole.tsx');
  assert.match(console_, /id: 'signin', label: 'Sign in', src: '\/'/);
  assert.match(console_, /id: 'caregiver', label: 'Caregiver', src: '\/caregiver\?preview=1'/);
  assert.match(console_, /id: 'patient', label: 'Care receiver', src: '\/patient\?preview=1'/);
  // Both apps open without signing in when the console asks for a preview.
  const home = read('../components/entry/DemoHome.tsx');
  assert.match(home, /get\('preview'\) === '1'\) \{\n\s+if \(role === 'caregiver'\) setPreview\(true\); else setSession\(PREVIEW_PATIENT\);/);
});
