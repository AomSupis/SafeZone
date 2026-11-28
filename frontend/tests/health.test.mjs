import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HEALTH_DICTS, HR_TREND_MAX, activityLabel, deviceButtons, familyAlertLine, formatSteps, hrWarning, liveIsStale, pushTick, sleepParts, trendPoints, weekBars, weekday} from '../lib/health.ts';

const live = (over = {}) => ({
  patient_id: 'p', sample: true, label: 'Sample data, not from a real device', at: '2026-11-28T03:00:00+00:00', tick_s: 5,
  activity: 'wandering', activity_since: null, last_reading_at: '2026-11-28T03:00:00+00:00', stale: false, moving: false,
  thresholds_note: '', alert: null,
  heart_rate: {bpm: 125, unit: 'bpm', resting_bpm: 70, threshold_bpm: 110, above_threshold: true},
  ...over,
});

test('every card label says sample data in both languages, and Thai has every key', () => {
  assert.equal(HEALTH_DICTS.en.sampleLabel, 'Sample data, not from a real device');
  assert.ok(HEALTH_DICTS.th.sampleLabel.includes('ตัวอย่าง'));
  assert.deepEqual(Object.keys(HEALTH_DICTS.th).sort(), Object.keys(HEALTH_DICTS.en).sort());
  assert.equal(HEALTH_DICTS.en.roadmap, 'Roadmap');
});

test('the patient screen has its own copy in both languages', () => {
  for (const lang of ['en', 'th']) {
    for (const key of ['patientOpen', 'patientOpenDesc', 'patientIntro', 'patientBack']) {
      assert.equal(typeof HEALTH_DICTS[lang][key], 'string', `${lang}.${key}`);
      assert.ok(HEALTH_DICTS[lang][key].length > 0, `${lang}.${key}`);
    }
  }
  assert.equal(HEALTH_DICTS.en.patientOpen, 'My health');
  assert.equal(HEALTH_DICTS.th.patientOpen, 'สุขภาพของฉัน');
  assert.ok(HEALTH_DICTS.en.patientIntro.includes('sample data'));
  assert.ok(HEALTH_DICTS.th.patientIntro.includes('ตัวอย่าง'));
});

test('the warning follows the backend flag, hides when stale, and names who was alerted', () => {
  assert.equal(hrWarning(null), false);
  assert.equal(hrWarning(live()), true);
  assert.equal(hrWarning(live({heart_rate: {bpm: 105, unit: 'bpm', resting_bpm: 70, threshold_bpm: 110, above_threshold: false}})), false);
  assert.equal(hrWarning(live({stale: true})), false);
  assert.equal(hrWarning(live(), true), false);
  assert.equal(familyAlertLine(HEALTH_DICTS.en, live()), null);
  const alerted = live({alert: {incident_id: 1, stage: 'line_sent', status: 'open', mock: true, sample: true, source: 'heart_rate'}});
  assert.equal(familyAlertLine(HEALTH_DICTS.en, alerted), 'Family alerted on LINE (mock, nothing was sent)');
  assert.equal(familyAlertLine(HEALTH_DICTS.en, live({alert: {...alerted.alert, mock: false}})), 'Family alerted on LINE');
  assert.ok(!HEALTH_DICTS.en.hrWarnBody.toLowerCase().includes('no one has been alerted'));
});

test('wandering copy only says moving when she is moving, and stale uses the Home helper', () => {
  const h = HEALTH_DICTS.en;
  assert.equal(activityLabel(h, 'wandering', false), 'Out of her zone');
  assert.equal(activityLabel(h, 'wandering', true), 'Out of her zone and moving');
  assert.equal(activityLabel(h, 'walking', true), 'Walking');
  const staleAt = (timestamp, now) => now - Date.parse(timestamp) > 8000;
  assert.equal(liveIsStale(live({stale: true}), 0, staleAt), true);
  assert.equal(liveIsStale(live({stale: false, last_reading_at: '2026-11-28T03:00:00+00:00'}), Date.parse('2026-11-28T03:00:20+00:00'), staleAt), true);
  assert.equal(liveIsStale(live({stale: false, last_reading_at: '2026-11-28T03:00:00+00:00'}), Date.parse('2026-11-28T03:00:02+00:00'), staleAt), false);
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

test('Whoop and Apple Watch stay roadmap; Garmin is not-configured unless the provider is live', () => {
  const h = HEALTH_DICTS.en;
  const idle = deviceButtons(h, {status: 'unconfigured'});
  assert.deepEqual(idle.map((b) => b.id), ['whoop', 'apple_watch', 'garmin']);
  assert.equal(idle[0].kind, 'roadmap');
  assert.equal(idle[1].kind, 'roadmap');
  assert.equal(idle[2].kind, 'not_configured');
  assert.equal(idle[2].badge, 'Not configured');
  assert.equal(idle[2].disabled, true);
  const live = deviceButtons(h, {status: 'live'});
  assert.equal(live[2].kind, 'live');
  assert.equal(live[2].badge, 'Connected');
  assert.equal(live[2].disabled, false);
  assert.equal(h.connectGarmin, 'Connect Garmin');
  assert.ok(h.connectWhoop && h.connectApple);
});
