import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  TIMELINE_FILTERS, TIMELINE_WORDS, appendDays, chatExpand, chatRead, chatSummary, dayLabel, filterDays, localDay, matchesChip, openAlertKey, rowCopy, rowTone,
} from '../lib/timeline.ts';
import {topicsTitle} from '../lib/care-overview.ts';
import {paths} from '../lib/api.ts';
import {caregiverTab} from '../lib/tabs.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

const exit = (over = {}) => ({
  id: 'exit-10', at: '2026-11-27T16:55:00+00:00', day: '2026-11-27', kind: 'zone_exit', title: 'Left the safe zone', detail: 'Nearest zone: Home',
  state: 'open', payload: {location_id: 10, zone: 'Home', alert_id: 3, incident_id: 1}, ...over,
});
const chat = (over = {}) => ({
  id: 'chat-r1', at: '2026-11-27T16:58:00+00:00', day: '2026-11-27', kind: 'chat', title: 'Rest & company', detail: 'Sai talked about rest and sleep and feelings (2 replies).',
  state: null, payload: {report_id: 'r1', name: 'Sai', topics: ['sleep', 'mood'], patient_turns: 2, transcript_shared: false, reviewed: false}, ...over,
});
const day = (date, items) => ({date, items});

test('chips: All shows the exit and the chat, Alerts hides the chat, Chats hides the exit', () => {
  assert.deepEqual([...TIMELINE_FILTERS], ['all', 'alerts', 'chats']);
  const days = [day('2026-11-27', [chat(), exit()])];
  assert.deepEqual(filterDays(days, 'all')[0].items.map((i) => i.kind), ['chat', 'zone_exit']);
  assert.deepEqual(filterDays(days, 'alerts')[0].items.map((i) => i.kind), ['zone_exit']);
  assert.deepEqual(filterDays(days, 'chats')[0].items.map((i) => i.kind), ['chat']);
  for (const kind of ['zone_entry', 'signal_gap', 'alert', 'incident', 'checkin']) {
    assert.ok(matchesChip({kind}, 'alerts') && !matchesChip({kind}, 'chats'), kind);
  }
  // A day with nothing left for the chip is dropped, not shown as an empty header.
  assert.deepEqual(filterDays([day('2026-11-26', [exit()])], 'chats'), []);
});

test('chip labels in English and Thai', () => {
  assert.deepEqual(TIMELINE_WORDS.en.chips, {all: 'All', alerts: 'Alerts', chats: 'Chats'});
  assert.deepEqual(TIMELINE_WORDS.th.chips, {all: 'ทั้งหมด', alerts: 'การแจ้งเตือน', chats: 'บทสนทนา'});
  assert.equal(TIMELINE_WORDS.en.title, 'Timeline');
  assert.equal(TIMELINE_WORDS.th.title, 'ไทม์ไลน์');
  for (const lang of ['en', 'th']) {
    const w = TIMELINE_WORDS[lang];
    for (const f of TIMELINE_FILTERS) assert.ok(w.empty[f].length > 0, `${lang} ${f}`);
    for (const s of ['open', 'handled', 'found']) assert.ok(w.state[s].length > 0, `${lang} ${s}`);
  }
});

test('days are the patient\'s calendar days: near midnight in Bangkok is already the next day', () => {
  assert.equal(localDay('2026-11-27T16:55:00Z', 'Asia/Bangkok'), '2026-11-27'); // 23:55
  assert.equal(localDay('2026-11-27T17:10:00Z', 'Asia/Bangkok'), '2026-11-28'); // 00:10
  assert.equal(localDay('2026-11-27T17:10:00Z', 'UTC'), '2026-11-27');
  const today = '2026-11-28';
  assert.equal(dayLabel('2026-11-28', today, 'en'), 'Today');
  assert.equal(dayLabel('2026-11-27', today, 'en'), 'Yesterday');
  assert.equal(dayLabel('2026-11-28', today, 'th'), 'วันนี้');
  assert.equal(dayLabel('2026-11-27', today, 'th'), 'เมื่อวาน');
  assert.equal(dayLabel('2026-03-01', '2026-03-02', 'en'), 'Yesterday', 'across a month end');
  assert.match(dayLabel('2026-11-20', today, 'en'), /Friday,? 20 November/);
  assert.match(dayLabel('2026-11-20', today, 'th'), /20/);
  assert.match(dayLabel('2026-11-20', today, 'th'), /[ก-๙]/);
});

test('an earlier page joins the day it continues and never repeats a row', () => {
  const first = [day('2026-11-28', [chat({id: 'a'})]), day('2026-11-27', [exit({id: 'b'})])];
  const earlier = [day('2026-11-27', [exit({id: 'b'}), exit({id: 'c'})]), day('2026-11-26', [exit({id: 'd'})])];
  const merged = appendDays(first, earlier);
  assert.deepEqual(merged.map((d) => [d.date, d.items.map((i) => i.id)]), [['2026-11-28', ['a']], ['2026-11-27', ['b', 'c']], ['2026-11-26', ['d']]]);
  assert.deepEqual(first[1].items.map((i) => i.id), ['b'], 'the shown page is not changed in place');
});

test('a chat row is the topic summary only, in the UI language; expand follows transcript_shared', () => {
  const item = chat();
  assert.equal(topicsTitle(item.payload.topics, 'en'), 'Rest & company');
  assert.equal(topicsTitle(item.payload.topics, 'th'), 'การพักผ่อนและเพื่อนคุย');
  assert.equal(topicsTitle([], 'en'), 'A little check-in');
  assert.equal(chatSummary(item, 'en'), 'Sai talked about rest and sleep and feelings · 2 replies');
  assert.equal(chatSummary(item, 'th'), 'Sai เล่าเรื่องการพักผ่อนและการนอน และความรู้สึก · 2 คำตอบ');
  assert.equal(chatSummary(chat({payload: {name: 'Sai', topics: [], patient_turns: 1}}), 'en'), 'Sai had a short check-in · 1 reply');
  assert.equal(chatExpand(item), 'summary');
  assert.equal(chatExpand(chat({payload: {...item.payload, transcript_shared: true}})), 'transcript');
  assert.equal(chatExpand(chat({payload: {report_id: 'r'}})), 'summary', 'missing flag stays private');
  assert.equal(TIMELINE_WORDS.en.summaryOnly, 'Only the summary was shared. The full conversation is private.');
  assert.equal(TIMELINE_WORDS.th.summaryOnly, 'แบ่งปันเฉพาะสรุป บทสนทนาฉบับเต็มยังเป็นส่วนตัว');

  const screen = read('../components/caregiver/Timeline.tsx');
  // The row renders the summary from the topics, never a transcript or quotes from the list payload.
  assert.match(screen, /title: topicsTitle\(item\.payload\.topics \?\? \[\], lang\), detail: chatSummary\(item, lang\)/);
  assert.doesNotMatch(screen, /evidence|\.quote/);
  // Expanding fetches the existing conversation route only when she shared the transcript; a 403 is summary-only.
  assert.match(screen, /const shared = chatExpand\(item\) === 'transcript'/);
  assert.match(screen, /if \(!shared\) \{ setState\('private'\); return; \}/);
  assert.match(screen, /companionCall<\{ messages: Message\[\] \}>\(`\/reports\/\$\{encodeURIComponent\(reportId\)\}\/conversation`\)/);
  assert.match(screen, /e\.message === 'conversation_not_shared' \? 'private' : 'error'/);
  assert.match(screen, /<ConversationThread messages=\{messages\}/);
});

test('an expanded shared chat can be marked read through the existing review route, then just says Read', () => {
  assert.equal(TIMELINE_WORDS.en.markRead, 'Mark as read');
  assert.equal(TIMELINE_WORDS.th.markRead, 'ทำเครื่องหมายว่าอ่านแล้ว');
  assert.equal(TIMELINE_WORDS.en.read, 'Read');
  assert.equal(TIMELINE_WORDS.th.read, 'อ่านแล้ว');
  assert.equal(paths.companionReview('p 1', 'r/1'), '/patients/p%201/companion/reports/r%2F1/review');
  // Read when the server says reviewed, or once marked here (before the next refresh).
  assert.equal(chatRead(chat(), new Set()), false);
  assert.equal(chatRead(chat(), new Set(['r1'])), true);
  assert.equal(chatRead(chat({payload: {...chat().payload, reviewed: true}}), new Set()), true);
  assert.equal(chatRead(chat({payload: {topics: []}}), new Set([''])), false, 'no report id, nothing to match');

  const screen = read('../components/caregiver/Timeline.tsx');
  assert.match(screen, /await apiFetch\(paths\.companionReview\(PATIENT_ID, reportId\), \{ method: 'POST' \}\)/);
  assert.match(screen, /read=\{chatRead\(item, readIds\)\} onRead=\{\(\) => markRead\(item\.payload\.report_id \?\? ''\)\}/);
  // Only under an expanded chat row, a quiet link while unread and plain text once read: no counts, no badges.
  assert.match(screen, /\{chat && expanded && <ReadControl read=\{read\} lang=\{lang\} onRead=\{onRead\} \/>\}/);
  assert.match(screen, /if \(read\) return <p className="cg-p cg-muted cg-tl-read">\{w\.read\}<\/p>/);
  assert.match(screen, /<button type="button" className="cg-link" disabled=\{state === 'saving'\} onClick=\{\(\) => void mark\(\)\}>\{w\.markRead\}<\/button>/);
  const control = screen.slice(screen.indexOf('function ReadControl'));
  assert.doesNotMatch(control, /cg-badge|cg-chip|unread|\.length/);
});

test('only open act-now rows still in the bell link to the alert screen; resolved rows are read-only', () => {
  assert.equal(openAlertKey(exit(), ['zone-3']), 'zone-3');
  assert.equal(openAlertKey(exit(), []), null, 'no longer in the bell');
  assert.equal(openAlertKey(exit({state: 'handled'}), ['zone-3']), null);
  assert.equal(openAlertKey(exit({state: 'found'}), ['zone-3']), null);
  const hr = {id: 'alert-4', kind: 'alert', state: 'open', payload: {alert_id: 4, alert_kind: 'heart_rate'}};
  assert.equal(openAlertKey(hr, ['health-4']), 'health-4');
  assert.equal(openAlertKey({...hr, payload: {alert_id: 5, alert_kind: 'care_help'}}, ['carehelp-5']), 'carehelp-5');
  const missed = {id: 'm', kind: 'checkin', state: 'open', payload: {outing_id: 'o1', event: 'missed'}};
  assert.equal(openAlertKey(missed, ['checkin-o1-2026-11-22T12:35:00+00:00']), 'checkin-o1-2026-11-22T12:35:00+00:00');
  assert.equal(openAlertKey({...missed, payload: {outing_id: 'o1', event: 'ok'}}, ['checkin-o1-x']), null);
  assert.equal(openAlertKey(chat(), ['zone-3']), null);
  assert.equal(rowTone(exit()), 'outside');
  assert.equal(rowTone(exit({state: 'found'})), 'brand');
});

test('rows read in English and Thai, with place and companion names localised', () => {
  const th = (s) => (s === 'Home' ? 'บ้าน' : s === 'Priya' ? 'ปรียา' : s);
  assert.deepEqual(rowCopy(exit(), 'en'), {title: 'Left the safe zone', detail: 'Near Home'});
  assert.deepEqual(rowCopy(exit(), 'th', th), {title: 'ออกนอกเขตปลอดภัย', detail: 'ใกล้บ้าน'});
  assert.equal(rowCopy({kind: 'signal_gap', payload: {minutes: 12}}, 'en').title, 'No signal for 12 min');
  assert.equal(rowCopy({kind: 'signal_gap', payload: {minutes: 12}}, 'th').title, 'ไม่มีสัญญาณ 12 นาที');
  assert.equal(rowCopy({kind: 'incident', payload: {step: 'found', by: 'Nok'}}, 'en').title, 'Found · closed by Nok');
  assert.equal(rowCopy({kind: 'incident', payload: {step: 'reply', by: 'dashboard'}}, 'th').title, 'รับทราบในแอปแล้ว');
  const out = {kind: 'checkin', payload: {event: 'need_help', companion_name: 'Priya', outing_title: 'Lunch', place_name: 'Home'}};
  assert.deepEqual(rowCopy(out, 'en'), {title: 'Priya needs help', detail: 'Lunch · Home'});
  assert.deepEqual(rowCopy(out, 'th', th), {title: 'ปรียา ต้องการความช่วยเหลือ', detail: 'Lunch · บ้าน'});
  assert.equal(rowCopy({kind: 'alert', payload: {alert_kind: 'heart_rate'}}, 'en').title, 'Heart-rate alert (sample)');
});

test('the timeline path carries the filter, the patient timezone and the page cursor', () => {
  assert.equal(paths.timeline('p 1'), '/patients/p%201/timeline?filter=all&tz=Asia%2FBangkok');
  assert.equal(paths.timeline('p', {filter: 'chats', tz: 'UTC', before: '2026-11-27T16:55:00+00:00', limit: 50}),
    '/patients/p/timeline?filter=chats&tz=UTC&before=2026-11-27T16%3A55%3A00%2B00%3A00&limit=50');
});

test('no history or care-reports route is left on Home, Settings or the screen list', () => {
  for (const file of ['../components/caregiver/Home.tsx', '../components/caregiver/Settings.tsx', '../components/caregiver/CaregiverApp.tsx', '../components/caregiver/context.ts']) {
    const src = read(file);
    assert.doesNotMatch(src, /name: 'history'/, file);
    assert.doesNotMatch(src, /care-reports/, file);
  }
  assert.equal(caregiverTab('history'), 'home', 'an unknown screen falls back to Home');
  assert.match(read('../components/caregiver/CaregiverApp.tsx'), /screen\.name === 'timeline' && <Timeline \/>/);
  assert.match(read('../app/layout.tsx'), /import '\.\/timeline\.css';/);
});

// ---- Route detours (R3 item 2) ----
import {detourRows, mergeDetours} from '../lib/timeline.ts';

const steps = (...rows) => rows.map(([at, active, distanceM]) => ({at: `2026-11-27T${at}:00+00:00`, active, distanceM}));

test('detours: one Alerts-type row per run of off-route readings, with the farthest distance and when she was back', () => {
  const rows = detourRows(steps(['10:00', false, 10], ['10:01', true, 90], ['10:02', true, 140], ['10:03', false, 20], ['11:00', true, 80]), 'Asia/Bangkok');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => [r.kind, r.state, r.payload.alert_kind]), [['alert', null, 'detour'], ['alert', null, 'detour']]);
  assert.equal(rows[0].at, '2026-11-27T10:01:00+00:00');
  assert.equal(rows[0].payload.distance_m, 140);
  assert.equal(rows[0].payload.ended_at, '2026-11-27T10:03:00+00:00');
  assert.equal(rows[1].payload.ended_at, null, 'the second detour is still going');
  assert.equal(rows[0].day, '2026-11-27');
  assert.deepEqual(detourRows(steps(['10:00', false, 5]), 'Asia/Bangkok'), []);
});

test('detours: a detour row is never a bell row and never opens the alert screen', () => {
  const [row] = detourRows(steps(['10:01', true, 90]), 'Asia/Bangkok');
  assert.equal(openAlertKey(row, ['route-2026-11-27T10:01:00+00:00', 'zone-1']), null);
  for (const chip of ['all', 'alerts']) assert.ok(matchesChip(row, chip));
  assert.ok(!matchesChip(row, 'chats'));
  assert.equal(rowTone(row), 'brand');
});

test('detours: copy in English and Thai, ongoing and ended', () => {
  const [ended, ongoing] = detourRows(steps(['10:01', true, 140], ['10:03', false, 20], ['11:00', true, 80]), 'Asia/Bangkok');
  assert.deepEqual(rowCopy(ended, 'en'), {title: 'Off her usual route', detail: 'Up to about 140 m from her usual route. Back on her usual route.'});
  assert.equal(rowCopy(ongoing, 'en').detail, 'Up to about 80 m from her usual route. Still off her usual route.');
  assert.equal(rowCopy(ended, 'th').title, 'ออกนอกเส้นทางปกติ');
  assert.match(rowCopy(ended, 'th').detail, /140 ม\./);
  assert.match(rowCopy(ongoing, 'th').detail, /ยังอยู่นอกเส้นทาง/);
});

test('detours merge into the loaded days, newest first, without duplicates, and wait for an unloaded earlier page', () => {
  const rows = detourRows(steps(['10:01', true, 90], ['10:02', false, 5]), 'Asia/Bangkok');
  const days = [day('2026-11-27', [chat({at: '2026-11-27T16:58:00+00:00'}), exit({at: '2026-11-27T09:00:00+00:00'})])];
  const merged = mergeDetours(days, rows, false);
  assert.deepEqual(merged[0].items.map((i) => i.kind + ':' + i.at.slice(11, 16)), ['chat:16:58', 'alert:10:01', 'zone_exit:09:00']);
  assert.equal(mergeDetours(merged, rows, false)[0].items.length, 3, 'a second merge adds nothing');
  const early = detourRows(steps(['07:00', true, 90], ['07:05', false, 5]), 'Asia/Bangkok');
  assert.equal(mergeDetours(days, early, true)[0].items.length, 2, 'older than the oldest loaded row, more pages exist: not shown yet');
  assert.equal(mergeDetours(days, early, false)[0].items.length, 3);
  assert.deepEqual(mergeDetours([], rows, false).map((d) => d.date), ['2026-11-27']);
});

test('the Timeline screen merges derived detours from her history, except on the Chats chip', () => {
  const src = read('../components/caregiver/Timeline.tsx');
  assert.ok(src.includes('detourRows(routeSteps(data.history)') && src.includes("chip === 'chats' ? days : mergeDetours"));
});
