import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test("the photo feed is called Updates (EN) and อัปเดต (TH), not Check-in", () => {
  const feed = read('../components/checkins/CheckInFeed.tsx');
  assert.match(feed, /title: 'Updates'/);
  assert.match(feed, /title: 'อัปเดต'/);
  assert.doesNotMatch(feed, /[Cc]heck-in/);
  assert.doesNotMatch(feed, /เช็กอิน/);
  const entry = read('../lib/entry-i18n.ts');
  assert.match(entry, /day: 'Updates'/);
  assert.match(entry, /day: 'อัปเดต'/);
  const tabs = read('../lib/tabs.ts');
  assert.match(tabs, /updates: 'Updates'/);
  assert.match(tabs, /updates: 'อัปเดต'/);
});

test('the LINE outing check-in and the voice check-in keep their wording', () => {
  assert.match(read('../app/checkin/[token]/page.tsx'), /checkin/);
  assert.match(read('../lib/caregiver/i18n.ts'), /CHECK IN/);
});
