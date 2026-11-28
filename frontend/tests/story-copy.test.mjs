import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {STORY_WORDS} from '../lib/story.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const allCopy = (lang) => JSON.stringify(STORY_WORDS[lang]);

test('the photo feed is called Story (EN) and เรื่องราว (TH), not Updates or Check-in', () => {
  assert.equal(STORY_WORDS.en.title, 'Story');
  assert.equal(STORY_WORDS.th.title, 'เรื่องราว');
  const feed = read('../components/checkins/CheckInFeed.tsx');
  assert.match(feed, /STORY_WORDS\[lang\]/, 'the feed takes its words from lib/story.ts');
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

test('no "update" wording is left anywhere in the Story copy, in either language', () => {
  for (const lang of ['en', 'th']) {
    assert.doesNotMatch(allCopy(lang), /update/i, lang);
    assert.doesNotMatch(allCopy(lang), /อัปเดต/, lang);
    assert.doesNotMatch(allCopy(lang), /[Cc]heck-in|เช็กอิน/, lang);
  }
  assert.doesNotMatch(read('../components/checkins/CheckInFeed.tsx'), /[Uu]pdates?\b|อัปเดต/);
  assert.equal(STORY_WORDS.en.publish, 'Share a moment');
  assert.equal(STORY_WORDS.en.loading, 'Loading your story…');
  assert.equal(STORY_WORDS.th.publish, 'แบ่งปันช่วงเวลานี้');
  assert.equal(STORY_WORDS.th.loading, 'กำลังโหลดเรื่องราวของคุณ…');
});

test('every Story string exists in both languages and none is empty', () => {
  assert.deepEqual(Object.keys(STORY_WORDS.th).sort(), Object.keys(STORY_WORDS.en).sort());
  for (const lang of ['en', 'th']) for (const [key, value] of Object.entries(STORY_WORDS[lang])) assert.ok(value.trim(), `${lang}.${key}`);
  // Thai copy is really Thai, not English left behind (names of file formats aside).
  for (const key of ['title', 'publish', 'loading', 'reply', 'replies', 'today', 'yesterday', 'lookBack', 'pickDay', 'nearest', 'none']) {
    assert.match(STORY_WORDS.th[key], /[฀-๿]/, key);
  }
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
