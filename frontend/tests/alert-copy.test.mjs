import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DICTS} from '../lib/caregiver/i18n.ts';

test('heart-rate alert subtitle has its own copy in English and Thai, not "Left at"', () => {
  for (const lang of ['en', 'th']) {
    const t = DICTS[lang];
    const sub = t.healthWhen('14:05', '2 min ago');
    assert.ok(sub.includes('14:05') && sub.includes('2 min ago'));
    assert.notEqual(sub, t.zoneWhen('14:05', '2 min ago'));
  }
  assert.match(DICTS.en.healthWhen('14:05', 'x'), /^Heart rate high since/);
  assert.doesNotMatch(DICTS.en.healthWhen('14:05', 'x'), /Left at/);
});

test('the heart-rate alert screen uses healthWhen for its subtitle', () => {
  const src = readFileSync(new URL('../components/caregiver/Alerts.tsx', import.meta.url), 'utf8');
  const health = src.slice(src.indexOf('function HealthAlert'));
  assert.match(health.slice(0, 2000), /sub=\{t\.healthWhen\(/);
  assert.doesNotMatch(health.slice(0, 2000), /sub=\{t\.zoneWhen\(/);
});
