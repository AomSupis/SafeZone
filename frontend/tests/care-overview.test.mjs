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
