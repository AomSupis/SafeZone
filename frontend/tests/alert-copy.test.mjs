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
  assert.match(health.slice(0, 2000), /t\.healthWhen/);
  assert.doesNotMatch(health.slice(0, 2000), /sub=\{t\.zoneWhen\(/);
});

test('a care-companion help alert is its own kind with its own EN/TH copy, never "Left at" or a zone exit', () => {
  const data = readFileSync(new URL('../lib/caregiver/data.ts', import.meta.url), 'utf8');
  assert.match(readFileSync(new URL('../lib/caregiver/bell.ts', import.meta.url), 'utf8'), /pending\.kind === 'care_help' \? 'carehelp'/);
  assert.match(data, /kind\?: 'zone' \| 'heart_rate' \| 'care_help'/);
  for (const lang of ['en', 'th']) {
    const t = DICTS[lang];
    assert.ok(t.careHelpTitle && t.careHelpWhy && t.ladderCareHelp);
    assert.ok(t.careHelpWhen('10:00', '30 s ago').includes('10:00'));
    assert.notEqual(t.careHelpTitle, t.zoneTitle);
    assert.notEqual(t.careHelpTitle, t.healthTitle);
  }
  assert.match(DICTS.th.careHelpTitle, /[ก-๙]/);
  const src = readFileSync(new URL('../components/caregiver/Alerts.tsx', import.meta.url), 'utf8');
  assert.match(src, /alert\.kind === 'carehelp' && <HealthAlert alert=\{alert\} careHelp/);
  assert.match(src, /s\.kind === 'care_help'/);
});

test('a zone-exit step attached to another incident has EN/TH ladder copy and a label branch', () => {
  for (const lang of ['en', 'th']) assert.ok(DICTS[lang].ladderZoneExit.length > 0);
  assert.match(readFileSync(new URL('../components/caregiver/Alerts.tsx', import.meta.url), 'utf8'), /s\.kind === 'zone_exit'/);
});
