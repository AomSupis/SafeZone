import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the welcome screen says SafeZone is for memory or cognitive difficulties, not only dementia (EN and TH)', () => {
  const entry = read('../lib/entry-i18n.ts');
  assert.match(entry, /forWho: 'For people living with memory or cognitive difficulties, including dementia, after a stroke or from medication side effects/);
  assert.match(entry, /forWho: 'สำหรับผู้ที่มีปัญหาด้านความจำหรือการรับรู้ รวมถึงภาวะสมองเสื่อม หลังโรคหลอดเลือดสมอง หรือจากผลข้างเคียงของยา/);
  assert.match(read('../components/entry/Welcome.tsx'), /\{t\.forWho\}/, 'the role step shows the line');
});

test('the README intro uses the same broadened audience', () => {
  assert.match(read('../../README.md'), /people living with memory or cognitive difficulties, including dementia, after a stroke or from medication side effects/);
});

test('the caregiver Health intro carries the audience line (EN and TH); the patient view does not', () => {
  const health = read('../lib/health.ts');
  assert.match(health, /audience: 'For people living with memory or cognitive difficulties, including after a stroke or from medication side effects\.'/);
  assert.match(health, /audience: 'สำหรับผู้ที่มีปัญหาด้านความจำหรือการรับรู้ รวมถึงหลังโรคหลอดเลือดสมอง หรือจากผลข้างเคียงของยา'/);
  assert.match(read('../components/caregiver/Health.tsx'), /audience=\{h\.audience\}/);
  assert.match(read('../components/health/HealthCards.tsx'), /\{audience && <p[^>]*>\{audience\}<\/p>\}/);
  assert.doesNotMatch(read('../components/entry/PatientHealth.tsx'), /audience=/);
});
