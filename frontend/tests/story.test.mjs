import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  ACCEPT, MAX_BYTES, MAX_FILES, MAX_TOTAL_BYTES, STORY_WORDS, authorLine, fileProblem, groupByDay, jumpTarget, localDay, replyLabel, storyDayLabel, storyTime,
} from '../lib/story.ts';
import {paths} from '../lib/api.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const feed = read('../components/checkins/CheckInFeed.tsx');
const MB = 1024 * 1024;

// ---- Caps -----------------------------------------------------------------------------------------

test('upload caps are unchanged and match backend/checkins.py', () => {
  assert.equal(MAX_FILES, 4);
  assert.equal(MAX_BYTES, 25 * MB);
  assert.equal(MAX_TOTAL_BYTES, 100 * MB);
  assert.equal(ACCEPT, 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime');
  const backend = read('../../backend/checkins.py');
  assert.match(backend, /MAX_FILES = 4\b/);
  assert.match(backend, /MAX_FILE_BYTES = 25 \* 1024 \* 1024/);
  assert.match(backend, /MAX_TOTAL_BYTES = 100 \* 1024 \* 1024/);
  for (const mime of ACCEPT.split(',')) assert.ok(backend.includes(`'${mime}'`), mime);
  // The feed uses these caps, not its own copies.
  assert.match(feed, /accept=\{ACCEPT\}/);
  assert.match(feed, /fileProblem\(next\)/);
  assert.doesNotMatch(feed, /const (MAX_BYTES|ACCEPT) =/);
});

test('fileProblem checks count, size, empty and type in that order', () => {
  const jpg = (size = MB) => ({size, type: 'image/jpeg'});
  assert.equal(fileProblem([jpg()]), null);
  assert.equal(fileProblem([jpg(), jpg(), jpg(), jpg()]), null);
  assert.equal(fileProblem([jpg(MAX_BYTES)]), null);
  assert.equal(fileProblem([jpg(), jpg(), jpg(), jpg(), jpg()]), 'countError');
  assert.equal(fileProblem([jpg(MAX_BYTES + 1)]), 'sizeError');
  assert.equal(fileProblem([jpg(0)]), 'emptyFile');
  assert.equal(fileProblem([{size: MB, type: 'application/pdf'}]), 'typeError');
  assert.equal(fileProblem([{size: MB, type: 'video/quicktime'}]), null);
  assert.equal(fileProblem([{size: MB, type: 'image/heic'}]), 'typeError');
});

// ---- No counts or badges -------------------------------------------------------------------------

test('Story shows no counts or badges: the replies toggle never carries a number', () => {
  for (const lang of ['en', 'th']) {
    for (const count of [0, 1, 2, 9, 12, 100]) {
      for (const open of [false, true]) assert.doesNotMatch(replyLabel(count, open, lang), /\d/, `${lang} ${count} ${open}`);
    }
    assert.equal(replyLabel(0, false, lang), STORY_WORDS[lang].reply);
    assert.equal(replyLabel(3, false, lang), STORY_WORDS[lang].replies);
    assert.equal(replyLabel(3, true, lang), STORY_WORDS[lang].hideReplies);
  }
  assert.doesNotMatch(feed, /\{post\.comments\.length\}/, 'no comment count rendered');
  assert.doesNotMatch(feed, /comments\.length\s*\}\s*</);
  assert.doesNotMatch(feed, /<span>\{[^}]*\.length\}<\/span>/);
  assert.doesNotMatch(feed, /ci-count|st-count|badge/i);
  assert.doesNotMatch(feed, /\blikes?\b/i);
  assert.doesNotMatch(read('../app/story.css'), /count|badge/i);
});

// ---- Both roles, one feed ------------------------------------------------------------------------

test('both apps render the same feed; each side posts with its own role to the same patient', () => {
  assert.match(read('../components/caregiver/CaregiverApp.tsx'), /screen\.name === 'story' && <CheckInFeed\/>/);
  assert.match(read('../components/entry/DemoHome.tsx'), /tab === 'story' \?[^:]*<CheckInFeed author=\{session\}\/>/);
  // Without a session the feed is the caregiver's (CaregiverApp); the patient passes her own session.
  assert.match(feed, /provided \|\| \{ role: 'caregiver', name: 'Nok' \}/);
  // Reading and posting use the one patient's checkins path, with no role filter, and the author's own role.
  assert.match(feed, /apiFetch<Page>\(paths\.checkins\(PATIENT_ID\)/);
  assert.match(feed, /apiFetchForm<Post>\(paths\.checkins\(PATIENT_ID\), body/);
  assert.match(feed, /body\.set\('author_role', author\.role\)/);
  assert.match(feed, /author_role: author\.role/);
  assert.doesNotMatch(feed, /author_role\s*===?\s*'(patient|caregiver)'\s*\)\s*\.filter|\.filter\([^)]*author_role/);
  assert.equal(paths.checkins('patient_001'), '/patients/patient_001/checkins');
  assert.equal(paths.checkins('patient_001', 42), '/patients/patient_001/checkins?before_id=42');
});

test('the byline is gentle: her name alone, or "Nok · caregiver"', () => {
  assert.equal(authorLine({author_name: 'Sai', author_role: 'patient'}, 'en'), 'Sai');
  assert.equal(authorLine({author_name: 'Nok', author_role: 'caregiver'}, 'en'), 'Nok · caregiver');
  assert.equal(authorLine({author_name: 'นก', author_role: 'caregiver'}, 'th'), 'นก · ผู้ดูแล');
});

// ---- Days in the patient's timezone --------------------------------------------------------------

test('posts group by the patient-local day, not UTC or the browser', () => {
  const posts = [
    {id: 4, created_at: '2026-11-28T02:00:00+00:00'}, // 09:00 Bangkok, 28th
    {id: 3, created_at: '2026-11-27T17:10:00+00:00'}, // 00:10 Bangkok, 28th (still the 27th in UTC)
    {id: 2, created_at: '2026-11-27T16:55:00+00:00'}, // 23:55 Bangkok, 27th
    {id: 1, created_at: '2026-11-25T05:00:00+00:00'},
  ];
  const days = groupByDay(posts, 'Asia/Bangkok');
  assert.deepEqual(days.map((d) => [d.date, d.posts.map((p) => p.id)]), [['2026-11-28', [4, 3]], ['2026-11-27', [2]], ['2026-11-25', [1]]]);
  assert.deepEqual(groupByDay(posts, 'UTC').map((d) => d.date), ['2026-11-28', '2026-11-27', '2026-11-25']);
  assert.deepEqual(groupByDay(posts, 'UTC')[1].posts.map((p) => p.id), [3, 2]);
  assert.deepEqual(groupByDay([], 'Asia/Bangkok'), []);
  assert.equal(localDay('2026-11-27T17:10:00Z', 'Asia/Bangkok'), '2026-11-28');
  assert.equal(storyTime('2026-11-27T17:10:00Z', 'en', 'Asia/Bangkok'), '00:10');
  // The feed groups and times with PATIENT_TZ.
  assert.match(feed, /groupByDay\(posts, PATIENT_TZ\)/);
  assert.match(feed, /localDay\(clockNow\(\), PATIENT_TZ\)/);
});

test('day headers read Today, Yesterday, then a short date, in EN and TH', () => {
  const today = '2026-11-28';
  assert.equal(storyDayLabel('2026-11-28', today, 'en'), 'Today');
  assert.equal(storyDayLabel('2026-11-27', today, 'en'), 'Yesterday');
  assert.equal(storyDayLabel('2026-11-28', today, 'th'), 'วันนี้');
  assert.equal(storyDayLabel('2026-11-27', today, 'th'), 'เมื่อวาน');
  assert.equal(storyDayLabel('2026-11-26', today, 'en'), 'Thu 26 Nov');
  assert.match(storyDayLabel('2026-11-26', today, 'th'), /26/);
  assert.match(storyDayLabel('2026-11-26', today, 'th'), /[฀-๿]/);
  assert.match(storyDayLabel('2025-12-31', today, 'en'), /^Wed,? 31 Dec 2025$/, 'another year says which');
  // Yesterday across a month boundary.
  assert.equal(storyDayLabel('2026-11-30', '2026-12-01', 'en'), 'Yesterday');
});

// ---- Look back to a day --------------------------------------------------------------------------

test('look back: found, load older pages, closest earlier day, or nothing', () => {
  const dates = ['2026-11-28', '2026-11-26', '2026-11-20'];
  assert.deepEqual(jumpTarget(dates, '2026-11-26', true), {kind: 'found', date: '2026-11-26'});
  assert.deepEqual(jumpTarget(dates, '2026-11-26', false), {kind: 'found', date: '2026-11-26'});
  // Older than everything loaded: fetch another page with `before_id`.
  assert.deepEqual(jumpTarget(dates, '2026-11-10', true), {kind: 'load'});
  // Inside the loaded span but nothing that day: the closest earlier day.
  assert.deepEqual(jumpTarget(dates, '2026-11-27', true), {kind: 'nearest', date: '2026-11-26'});
  assert.deepEqual(jumpTarget(dates, '2026-11-21', false), {kind: 'nearest', date: '2026-11-20'});
  // After the newest day: the newest earlier one.
  assert.deepEqual(jumpTarget(dates, '2026-11-29', false), {kind: 'nearest', date: '2026-11-28'});
  // Everything is loaded and the day is before the first post.
  assert.deepEqual(jumpTarget(dates, '2026-11-01', false), {kind: 'none'});
  assert.deepEqual(jumpTarget([], '2026-11-01', false), {kind: 'none'});
  // The feed loads older pages with the existing before_id pagination and moves focus to the day.
  assert.match(feed, /paths\.checkins\(PATIENT_ID, before\)/);
  assert.match(feed, /jumpTarget\(dates, wanted, hasMore\)/);
  assert.match(feed, /type="date" max=\{today\}/);
  assert.match(feed, /heading\?\.focus\(/);
});

test('look-back controls are large enough to tap', () => {
  const css = read('../app/story.css');
  assert.match(css, /\.st-day-chip\{[^}]*min-height:48px/);
  assert.match(css, /\.st-pick input\{[^}]*min-height:48px/);
  assert.match(css, /\.st-reply-toggle\{[^}]*min-height:48px/);
  assert.match(read('../app/layout.tsx'), /import '\.\/story\.css';/);
});
