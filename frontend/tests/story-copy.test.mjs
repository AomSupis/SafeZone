import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the photo feed is called Story (EN) and เรื่องราว (TH), not Updates or Check-in', () => {
  const feed = read('../components/checkins/CheckInFeed.tsx');
  assert.match(feed, /title: 'Story'/);
  assert.match(feed, /title: 'เรื่องราว'/);
  assert.doesNotMatch(feed, /title: 'Updates'/);
  assert.doesNotMatch(feed, /title: 'อัปเดต'/);
  assert.doesNotMatch(feed, /[Cc]heck-in/);
  assert.doesNotMatch(feed, /เช็กอิน/);
  const entry = read('../lib/entry-i18n.ts');
  assert.match(entry, /day: 'Story'/);
  assert.match(entry, /day: 'เรื่องราว'/);
  assert.doesNotMatch(entry, /day: 'Updates'/);
  assert.doesNotMatch(entry, /day: 'อัปเดต'/);
  const tabs = read('../lib/tabs.ts');
  assert.match(tabs, /story: 'Story'/);
  assert.match(tabs, /story: 'เรื่องราว'/);
  assert.match(tabs, /timeline: 'Timeline'/);
  assert.match(tabs, /timeline: 'ไทม์ไลน์'/);
  assert.doesNotMatch(tabs, /updates/i);
  assert.doesNotMatch(tabs, /อัปเดต/);
});

test('Story keeps the checkins API: routes and paths are not renamed', () => {
  const api = read('../lib/api.ts');
  assert.match(api, /\/checkins/);
  assert.match(read('../components/checkins/CheckInFeed.tsx'), /paths\.checkinMedia\(/);
});

test('the LINE outing check-in and the voice check-in keep their wording', () => {
  assert.match(read('../app/checkin/[token]/page.tsx'), /checkin/);
  assert.match(read('../lib/caregiver/i18n.ts'), /CHECK IN/);
});
