import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DICTS} from '../lib/caregiver/i18n.ts';
import {isActNow, pendingApiAlert} from '../lib/caregiver/bell.ts';
import {homeBanner} from '../lib/caregiver/home-banner.ts';
import {openAlertKey, rowCopy} from '../lib/timeline.ts';
import {HEALTH_DICTS} from '../lib/health.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const fallAlert = {id: 7, patient_id: 'p', location_id: 3, timestamp: '2026-11-28T03:00:00Z', message: 'Possible fall (simulated in the demo).', acknowledged_at: null, kind: 'fall_detected'};

test('a simulated fall is an act-now alert in the bell and on the Home banner', () => {
  const a = pendingApiAlert([fallAlert]);
  assert.equal(a.kind, 'fall');
  assert.equal(a.key, 'fall-7');
  assert.ok(isActNow(a));
  assert.equal(homeBanner(DICTS.en, [a]).title, 'Possible fall (simulated)');
  assert.equal(homeBanner(DICTS.th, [a]).title, 'อาจมีการหกล้ม (จำลอง)');
});

test('Timeline rows for a fall are labelled simulated and not confirmed, and open the alert while it is in the bell', () => {
  const row = {kind: 'alert', state: 'open', payload: {alert_id: 7, alert_kind: 'fall_detected'}};
  assert.equal(rowCopy(row, 'en').title, 'Possible fall (simulated)');
  assert.match(rowCopy(row, 'en').detail, /not confirmed/);
  assert.match(rowCopy(row, 'th').detail, /ยังไม่ได้ยืนยัน/);
  assert.equal(openAlertKey(row, ['fall-7']), 'fall-7');
  assert.equal(rowCopy({kind: 'incident', payload: {step: 'fall', mock: true}}, 'en').title, 'Possible fall added (simulated)');
});

test('fall copy is honest in EN and TH (possible tracker capability, not confirmed)', () => {
  for (const lang of ['en', 'th']) {
    for (const key of ['fallTitle', 'fallWhy', 'ladderFall']) assert.ok(DICTS[lang][key], `${lang}.${key}`);
    for (const key of ['fallTitle', 'fallBadge', 'fallBody']) assert.ok(HEALTH_DICTS[lang][key], `${lang}.${key}`);
  }
  assert.match(DICTS.en.fallWhy, /possible tracker-hardware capability, not confirmed/);
  assert.match(HEALTH_DICTS.en.fallBadge, /not confirmed/);
  assert.match(read('../components/health/HealthCards.tsx'), /className="cg-card hz-card hz-fall"/);
});

test('the demo console has a Simulate fall button that posts a fresh reading, then the demo-only fall event', () => {
  const src = read('../components/demo/DemoConsole.tsx');
  assert.match(src, />Simulate fall<\/button>/);
  assert.match(src, /await post\(walker\.current\.position\);[^\n]*\n\s*const r = await call<\{ result: string \}>\(`\/patients\/\$\{PATIENT_ID\}\/health\/fall`, 'POST'\)/);
});

test('the alert screen renders a fall with the shared ladder layout', () => {
  const src = read('../components/caregiver/Alerts.tsx');
  assert.match(src, /alert\.kind === 'fall' && <HealthAlert alert=\{alert\} fall \/>/);
  assert.match(src, /s\.kind === 'fall' \? t\.ladderFall/);
});

test('Test cases has a fall scenario: she sets off, stops halfway, then the console simulates the fall', async () => {
  const {SCENARIOS, dueSteps} = await import('../lib/demo/scenarios.ts');
  const s = SCENARIOS.find((x) => x.id === 'fall');
  assert.ok(s, 'a fall scenario exists');
  assert.match(s.blurb, /simulated/);
  const steps = dueSteps(s, 1000, 0).map((x) => x.do);
  assert.ok(steps.indexOf('move') < steps.indexOf('fall'), 'she is out walking before the fall');
  assert.ok(steps.indexOf('stop') <= steps.indexOf('fall'), 'she stops where she fell');
  const console_ = read('../components/demo/DemoConsole.tsx');
  assert.match(console_, /const PROBLEMS = \[[^\]]*'fall'/);
  assert.match(console_, /s\.do === 'fall'\) await simulateFall\(\)/);
});
