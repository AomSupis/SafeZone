import {test} from 'node:test';
import assert from 'node:assert/strict';
import {metres, makeTrack, pointAt, tickPlan, startRoute, startWander, step, idle, offset, awayHeading, MAX_STEP_M} from '../lib/demo/engine.ts';
import {SCENARIOS, dueSteps} from '../lib/demo/scenarios.ts';
import {clockNow, clockSpeed, syncClock} from '../lib/caregiver/clock.ts';

const A = [-0.1278, 51.5074];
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
  const s = SCENARIOS.find((x) => x.id === 'on-time');
  assert.deepEqual(dueSteps(s, 4, 0), []);
  const first = dueSteps(s, 5, 0);
  assert.equal(first.length, 2);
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
