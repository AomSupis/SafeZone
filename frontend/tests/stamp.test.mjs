import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {API_MAX_AHEAD_MS, nextStamp} from '../lib/demo/stamp.ts';


/** Stamps for one scenario: `seconds` of real time at `speed`x, one reading a second, as the console sends them. */
function run(start, last, seconds, speed) {
  const stamps = [];
  for (let s = 0; s < seconds; s++) { last = nextStamp(start + s * 1000 * speed, last); stamps.push(last); }
  return {stamps, last};
}

test('stamps never go backwards', () => {
  assert.equal(nextStamp(1000, 0), 1000);
  assert.equal(nextStamp(1000, 5000), 5001);
});

test('B2: after a reset the second scenario stays inside the API time window', () => {
  const wall = Date.UTC(2026, 10, 28, 9, 0);
  const first = run(wall, 0, 180, 20);                     // ~3 real minutes at 20x
  assert.ok(first.last - (wall + 180_000) > API_MAX_AHEAD_MS, 'scenario 1 leaves the stamp far ahead of wall time');
  const resetAt = wall + 180_000;                           // /demo/reset puts the API clock back to wall time
  const stale = run(resetAt, first.last, 5, 1);            // what happened before the fix
  assert.ok(stale.stamps.every((t) => t - resetAt > API_MAX_AHEAD_MS), 'without the reset every reading would get 422');
  const fixed = run(resetAt, 0, 5, 1);                     // resetDemo sets lastStamp to 0
  assert.ok(fixed.stamps.every((t, i) => Math.abs(t - (resetAt + i * 1000)) < 5000), 'readings follow the API clock');
});

test('resetDemo clears lastStamp before anything is posted', () => {
  const src = readFileSync(new URL('../components/demo/DemoConsole.tsx', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('const resetDemo = useCallback'), src.indexOf('}, [ensureHomeZone'));
  const reset = body.indexOf('lastStamp.current = 0');
  assert.ok(reset > 0, 'resetDemo must reset lastStamp');
  assert.ok(reset < body.indexOf("call<ClockInfo>('/demo/reset'") && reset < body.indexOf('place(HOME)'));
});
