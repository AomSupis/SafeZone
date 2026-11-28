import test from 'node:test';
import assert from 'node:assert/strict';
import { VoiceConversation, speechLocale } from '../lib/voice-conversation.ts';

function fixture(reply = async text => `Reply to ${text}`) {
  const recognitions = [], speeches = [], states = [], errors = [], transcripts = [], sent = [];
  const voice = new VoiceConversation({
    recognize() {
      const recognition = { start() { this.started = true; }, abort() { this.aborted = true; } };
      recognitions.push(recognition); return recognition;
    },
    speak(text, language, done, failed) { const speech = { text, language, done, failed, canceled: false }; speeches.push(speech); return () => { speech.canceled = true; }; },
    async reply(text) { sent.push(text); return reply(text); },
    state: value => states.push(value), error: value => errors.push(value), transcript: value => transcripts.push(value),
  });
  return { voice, recognitions, speeches, states, errors, transcripts, sent };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
const result = (transcript, isFinal) => ({ isFinal, 0: { transcript } });

test('existing replies retain their spoken language after changing the interface language', () => {
  assert.equal(speechLocale('สวัสดีค่ะ คุณSai', 'en-GB'), 'th-TH');
  assert.equal(speechLocale('How are you?', 'th-TH'), 'en-GB');
  assert.equal(speechLocale('123', 'th-TH'), 'th-TH');
});

test('voice speaks first, listens after speech, sends final words once and reads the reply', async () => {
  const f = fixture(); f.voice.start('th-TH', 'สวัสดีค่ะ');
  assert.equal(f.recognitions.length, 0); assert.equal(f.speeches[0].language, 'th-TH');
  f.speeches[0].done(); const mic = f.recognitions[0];
  assert.equal(mic.lang, 'th-TH'); assert.equal(mic.continuous, false); assert.equal(mic.interimResults, true);
  mic.onresult({ resultIndex: 0, results: [result('วันนี้', false)] });
  assert.equal(f.sent.length, 0);
  mic.onresult({ resultIndex: 0, results: [result('วันนี้เหนื่อย', true)] });
  mic.onresult({ resultIndex: 0, results: [result('วันนี้เหนื่อย', true)] });
  const end = mic.onend; end(); end(); await flush();
  assert.deepEqual(f.sent, ['วันนี้เหนื่อย']);
  assert.equal(f.speeches[1].text, 'Reply to วันนี้เหนื่อย');
  assert.equal(f.recognitions.length, 1);
  f.speeches[1].done(); assert.equal(f.recognitions.length, 2);
});

test('pause cancels microphone and speech and ignores callbacks from an earlier run', async () => {
  let resolveReply;
  const f = fixture(() => new Promise(resolve => { resolveReply = resolve; }));
  f.voice.start('en-GB'); const mic = f.recognitions[0];
  mic.onresult({ resultIndex: 0, results: [result('I feel lonely', true)] }); mic.onend();
  f.voice.pause(); resolveReply('I am here'); await flush();
  assert.equal(f.speeches.length, 0); assert.equal(f.states.at(-1), 'paused');
  f.voice.start('en-GB', 'Hello'); const oldDone = f.speeches[0].done;
  f.voice.pause(); oldDone(); assert.equal(f.speeches[0].canceled, true); assert.equal(f.recognitions.length, 1);
  f.voice.start('en-GB'); const live = f.recognitions[1]; const staleResult = live.onresult;
  f.voice.pause(); assert.equal(live.aborted, true);
  staleResult({ resultIndex: 0, results: [result('ignored', true)] }); assert.deepEqual(f.sent, ['I feel lonely']);
});

test('permission denial and silence pause without repeated permission requests or fake messages', () => {
  const f = fixture(); f.voice.start('en-GB'); f.recognitions[0].onerror({ error: 'not-allowed' });
  assert.equal(f.errors.at(-1), 'not-allowed'); assert.equal(f.recognitions.length, 1); assert.equal(f.sent.length, 0);
  f.voice.start('en-GB'); f.recognitions[1].onend();
  assert.equal(f.errors.at(-1), 'no-speech'); assert.equal(f.states.at(-1), 'paused'); assert.equal(f.sent.length, 0);
});

test('failed replies stop auto listening and speech failures allow an explicit restart', async () => {
  const f = fixture(async () => { throw new Error('offline'); });
  f.voice.start('en-GB'); const mic = f.recognitions[0];
  mic.onresult({ resultIndex: 0, results: [result('Please call Nam', true)] }); mic.onend(); await flush();
  assert.equal(f.errors.at(-1), 'reply'); assert.equal(f.recognitions.length, 1);
  f.voice.start('en-GB', 'Hello'); f.speeches[0].failed();
  assert.equal(f.errors.at(-1), 'speech'); assert.equal(f.states.at(-1), 'paused');
  f.voice.start('th-TH'); assert.equal(f.recognitions[1].lang, 'th-TH');
});

test('a long utterance is not silently truncated or sent', () => {
  const f = fixture(); f.voice.start('en-GB'); const mic = f.recognitions[0];
  mic.onresult({ resultIndex: 0, results: [result('a'.repeat(2001), true)] }); mic.onend();
  assert.equal(f.errors.at(-1), 'too-long'); assert.equal(f.sent.length, 0);
});
