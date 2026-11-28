import test from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeVoice } from '../lib/realtime-voice.ts';

function setup(overrides = {}) {
  const tracks = [], peers = [], transcripts = [], errors = [], states = [], disconnected = [], offers = [];
  const f = { tracks, peers, transcripts, errors, states, disconnected, offers };
  f.voice = new RealtimeVoice({
    media: async () => { const track = { enabled: true, stop() { this.stopped = true; } }; tracks.push(track); return { getTracks: () => [track] }; },
    peer: () => {
      const dc = { sent: [], send(data) { this.sent.push(JSON.parse(data)); }, close() { this.closed = true; } };
      const pc = { dc, iceGatheringState: 'complete', connectionState: 'new', addTrack() {}, createDataChannel: () => dc,
        async createOffer() { return { type: 'offer', sdp: 'v=0\r\nm=audio' }; },
        async setLocalDescription(offer) { this.localDescription = offer; }, async setRemoteDescription(answer) { this.answer = answer; },
        close() { this.closed = true; },
      }; peers.push(pc); return pc;
    },
    audio: { srcObject: null, async play() {}, pause() {} },
    connect: async (sdp, language) => { offers.push({ sdp, language }); return { answer: 'answer', connection_id: `call_${offers.length}` }; },
    disconnect: async id => { disconnected.push(id); },
    transcript: item => transcripts.push(item), error: code => errors.push(code), state: (state, busy) => states.push({ state, busy }),
    ...overrides,
  });
  f.event = event => peers.at(-1).dc.onmessage({ data: JSON.stringify(event) });
  return f;
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('live voice negotiates once, waits for session readiness and uses Thai without exposing credentials', async () => {
  const f = setup();
  try {
    await f.voice.start('th');
    assert.equal(f.tracks[0].enabled, false);
    assert.equal(f.offers[0].language, 'th');
    f.event({ type: 'session.created' }); f.event({ type: 'session.created' });
    assert.equal(f.tracks[0].enabled, true);
    assert.equal(f.peers[0].dc.sent.length, 1);
    assert.equal(f.peers[0].dc.sent[0].type, 'response.create');
    assert.match(f.peers[0].dc.sent[0].response.instructions, /Thai/);
  } finally { await f.voice.stop(); }
  assert.equal(f.tracks[0].stopped, true); assert.equal(f.peers[0].closed, true);
  assert.deepEqual(f.disconnected, ['call_1']);
});

test('late microphone permission and canceled SDP negotiation never restart a stopped call', async () => {
  let resolveMedia; let stopped = false;
  const f = setup({ media: () => new Promise(resolve => { resolveMedia = resolve; }) });
  const connecting = f.voice.start('th'); await flush(); await f.voice.stop();
  resolveMedia({ getTracks: () => [{ stop() { stopped = true; } }] }); await connecting;
  assert.equal(stopped, true); assert.equal(f.peers.length, 0);
  let resolveOffer;
  const g = setup({ connect: () => new Promise(resolve => { resolveOffer = resolve; }) });
  const negotiating = g.voice.start('th'); await flush(); await g.voice.stop();
  resolveOffer({ answer: 'late answer', connection_id: 'late' }); await negotiating;
  assert.equal(g.peers[0].answer, undefined); assert.deepEqual(g.disconnected, ['late']);
});

test('final transcripts are deduplicated, retain order and keep reports busy while ASR is pending', async () => {
  const f = setup();
  try {
    await f.voice.start('th'); f.event({ type: 'session.created' });
    f.event({ type: 'conversation.item.created', item: { id: 'user_1' } });
    f.event({ type: 'input_audio_buffer.speech_started', item_id: 'user_1' });
    f.event({ type: 'input_audio_buffer.speech_stopped', item_id: 'user_1' });
    f.event({ type: 'input_audio_buffer.committed', item_id: 'user_1' });
    f.event({ type: 'conversation.item.created', item: { id: 'assistant_1' } });
    f.event({ type: 'output_audio_buffer.started' });
    f.event({ type: 'response.output_audio_transcript.done', item_id: 'assistant_1', transcript: 'ฉันพร้อมฟังค่ะ' });
    f.event({ type: 'output_audio_buffer.stopped' });
    assert.deepEqual(f.states.at(-1), { state: 'listening', busy: true });
    const user = { type: 'conversation.item.input_audio_transcription.completed', item_id: 'user_1', transcript: 'ฉันรู้สึกเหงา' };
    f.event(user); f.event(user);
    assert.equal(f.transcripts.length, 2);
    assert.deepEqual(f.transcripts.map(t => t.role), ['assistant', 'user']);
    assert.ok(f.transcripts[1].position < f.transcripts[0].position);
    assert.equal(f.transcripts[1].connection_id, 'call_1');
    assert.deepEqual(f.states.at(-1), { state: 'listening', busy: false });
  } finally { await f.voice.stop(); }
});

test('rejected API requests release the microphone and surface the real configuration state', async () => {
  const f = setup({ connect: async () => { throw new Error('voice_key_rejected'); } });
  await f.voice.start('th'); await flush();
  assert.equal(f.tracks[0].stopped, true); assert.equal(f.peers[0].closed, true);
  assert.equal(f.errors.at(-1), 'voice_key_rejected');
  assert.equal(f.states.at(-1).state, 'paused'); await f.voice.stop();
});

test('a pause ignores old events and discloses an incomplete turn rather than fabricating a transcript', async () => {
  const f = setup(); await f.voice.start('th'); f.event({ type: 'session.created' });
  f.event({ type: 'input_audio_buffer.speech_started', item_id: 'partial' });
  const oldHandler = f.peers[0].dc.onmessage; await f.voice.stop();
  oldHandler({ data: JSON.stringify({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'partial', transcript: 'late' }) });
  assert.equal(f.errors.at(-1), 'unfinished'); assert.equal(f.transcripts.length, 0);
});

test('quick double starts create only the most recent connection', async () => {
  const f = setup();
  await Promise.all([f.voice.start('en'), f.voice.start('th')]);
  assert.equal(f.offers.length, 1); assert.equal(f.offers[0].language, 'th'); await f.voice.stop();
});
