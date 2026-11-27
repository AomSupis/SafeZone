import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HEALTH_DICTS, HR_TREND_MAX, formatSteps, hrWarning, pushTick, sleepParts, trendPoints, weekBars, weekday} from '../lib/caregiver/health.ts';

const live = (bpm, above) => ({
  patient_id: 'p', sample: true, label: 'Sample data, not from a real device', at: '2026-11-28T03:00:00+00:00', tick_s: 5,
  activity: 'wandering', activity_since: null, thresholds_note: '',
  heart_rate: {bpm, unit: 'bpm', resting_bpm: 70, threshold_bpm: 110, above_threshold: above},
});

test('every card label says sample data in both languages, and Thai has every key', () => {
  assert.equal(HEALTH_DICTS.en.sampleLabel, 'Sample data, not from a real device');
  assert.ok(HEALTH_DICTS.th.sampleLabel.includes('ตัวอย่าง'));
  assert.deepEqual(Object.keys(HEALTH_DICTS.th).sort(), Object.keys(HEALTH_DICTS.en).sort());
  assert.equal(HEALTH_DICTS.en.roadmap, 'Roadmap');
});

test('the warning follows the backend flag and needs a live reading', () => {
  assert.equal(hrWarning(null), false);
  assert.equal(hrWarning(live(125, true)), true);
  assert.equal(hrWarning(live(105, false)), false);
});

test('ticks append, replace a repeated timestamp, and keep only the newest', () => {
  let t = [];
  t = pushTick(t, {at: 'a', bpm: 70});
  t = pushTick(t, {at: 'a', bpm: 72});
  assert.deepEqual(t, [{at: 'a', bpm: 72}]);
  for (let i = 0; i < 40; i++) t = pushTick(t, {at: String(i), bpm: 70 + i});
  assert.equal(t.length, HR_TREND_MAX);
  assert.equal(t.at(-1).bpm, 109);
});

test('trend points rise with bpm and stay inside the box', () => {
  assert.equal(trendPoints([], 100, 50), '');
  const pts = trendPoints([{at: '1', bpm: 50}, {at: '2', bpm: 140}, {at: '3', bpm: 300}], 100, 50).split(' ').map((p) => p.split(',').map(Number));
  assert.deepEqual(pts, [[0, 50], [50, 0], [100, 0]]);
});

test('week bars scale to the best day, sleep splits into hours and minutes', () => {
  const days = [{steps: 1000, sleep_h: 5}, {steps: 4000, sleep_h: 8}, {steps: 2000, sleep_h: 6.5}];
  assert.deepEqual(weekBars(days, 'steps'), [25, 100, 50]);
  assert.deepEqual(weekBars([{steps: 0, sleep_h: 0}], 'steps'), [0]);
  assert.deepEqual(sleepParts(6.5), {h: 6, m: 30});
  assert.deepEqual(sleepParts(7.995), {h: 8, m: 0});
  assert.equal(HEALTH_DICTS.en.sleepValue(6, 30), '6 h 30 min');
});

test('numbers and weekdays are localised without a timezone shift', () => {
  assert.equal(formatSteps(4321, 'en'), '4,321');
  assert.equal(weekday('2026-11-28', 'en'), 'Sat');
  assert.ok(weekday('2026-11-28', 'th').length > 0);
});
