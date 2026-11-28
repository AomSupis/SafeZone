import test from 'node:test';
import assert from 'node:assert/strict';
import { overviewNarrative, reportOverview, suggestedFollowup, excerpt } from '../lib/care-overview.ts';

test('narrative attributes negative self-reports without inventing a clinical or normal finding', () => {
  const highlights = [
    { name: 'Sai', quote: 'I did not sleep well.', topics: ['sleep'] },
    { name: 'Sai', quote: 'I feel lonely.', topics: ['mood'] },
    { name: 'Another person', quote: 'I do not want a call.', topics: ['support'] },
  ];
  const text = overviewNarrative({ highlights }, 'en');
  assert.match(text, /Sai shared: “I did not sleep well.” “I feel lonely.”/);
  assert.match(text, /Another person shared: “I do not want a call.”/);
  assert.doesNotMatch(text, /depression|normal|diagnosis|high risk/i);
  const thai = overviewNarrative({ highlights: [{ name: 'สาย', quote: 'ฉันไม่ได้กินข้าว' }] }, 'th');
  assert.equal(thai, 'สาย เล่าว่า: “ฉันไม่ได้กินข้าว”');
});

test('a single-report preview preserves missing topics and never pulls assistant claims into the summary', () => {
  const report = { id: 'r', name: 'Sai', patient_turns: 2, reviewed_at: null, unknown: ['food', 'plans'],
    evidence: [{ message_id: 1, quote: 'I did not sleep well.', topics: ['sleep'] }, { message_id: 2, quote: 'I feel lonely.', topics: ['mood'] }],
    messages: [{ role: 'assistant', text: 'You ate a full meal.' }],
  };
  const overview = reportOverview(report);
  assert.deepEqual(overview.unknown, ['food', 'plans']); assert.equal(overview.patient_turns, 2);
  assert.doesNotMatch(overviewNarrative(overview, 'en'), /meal/);
  assert.equal(suggestedFollowup([], 'en'), 'Ask if there is anything they would like to follow up on, at their own pace.');
});

test('long excerpts show omission without breaking emoji or changing the original negative wording', () => {
  assert.equal(excerpt('I did not eat. 💜💜💜', 16), 'I did not eat. 💜…');
  assert.equal(excerpt('I did not eat.'), 'I did not eat.');
});

// ---- Timeline overview card (R3 item 3) ----
import {readFileSync as readSrc} from 'node:fs';
import {OVERVIEW_CARD_WORDS, overviewCardCopy, overviewDay} from '../lib/care-overview.ts';

test('overview card: about the most recent loaded day with a shared chat, else today', () => {
  const days = [{date: '2026-11-28', items: [{kind: 'zone_exit'}]}, {date: '2026-11-27', items: [{kind: 'alert'}, {kind: 'chat'}]}, {date: '2026-11-26', items: [{kind: 'chat'}]}];
  assert.equal(overviewDay(days, '2026-11-28'), '2026-11-27');
  assert.equal(overviewDay([{date: '2026-11-27', items: [{kind: 'alert'}]}], '2026-11-28'), '2026-11-28');
  assert.equal(overviewDay([], '2026-11-28'), '2026-11-28');
});

test('overview card copy: counts and topics in English and Thai, never her quoted words', () => {
  const overview = {session_count: 2, unreviewed: 1, topics: ['sleep', 'mood'], highlights: [{name: 'Sai', quote: 'I could not sleep at all', report_id: 'r1', message_id: 1, topics: ['sleep']}]};
  assert.deepEqual(overviewCardCopy(overview, 'en'), {basis: '2 shared conversations', topics: 'Rest & sleep · Feelings', unreviewed: '1 not read yet'});
  assert.deepEqual(overviewCardCopy(overview, 'th'), {basis: 'บทสนทนาที่แบ่งปัน 2 ครั้ง', topics: 'การพักผ่อน · ความรู้สึก', unreviewed: 'ยังไม่ได้อ่าน 1 ครั้ง'});
  assert.ok(!JSON.stringify([overviewCardCopy(overview, 'en'), overviewCardCopy(overview, 'th')]).includes('sleep at all'));
  assert.equal(overviewCardCopy({session_count: 1, unreviewed: 0, topics: ['food']}, 'en').unreviewed, '');
  assert.equal(overviewCardCopy({session_count: 0, unreviewed: 0, topics: []}, 'en').basis, OVERVIEW_CARD_WORDS.en.none);
  assert.equal(overviewCardCopy({session_count: 0, unreviewed: 0, topics: []}, 'th').basis, OVERVIEW_CARD_WORDS.th.none);
});

test('overview card: the Timeline reads the existing overview API for that day, above the list, and not on Alerts', () => {
  const src = readSrc(new URL('../components/caregiver/Timeline.tsx', import.meta.url), 'utf8');
  assert.ok(src.includes('/reports/overview?day=${day}&tz='));
  assert.ok(src.indexOf('<OverviewCard') < src.indexOf('shown.map((day)'));
  assert.ok(src.includes("chip !== 'alerts' && <OverviewCard"));
  assert.ok(!src.includes('highlights') && !src.includes('quote'), 'the card never renders her quoted replies');
});
