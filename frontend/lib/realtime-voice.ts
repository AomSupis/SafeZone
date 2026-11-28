export type LiveState = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'paused';
export type LiveTranscript = { item_id: string; role: 'user' | 'assistant'; text: string; position: number; connection_id: string };
type LiveOptions = {
  media: () => Promise<MediaStream>; peer: () => RTCPeerConnection;
  audio: Pick<HTMLAudioElement, 'srcObject' | 'play' | 'pause'>;
  connect: (sdp: string, language: 'th' | 'en') => Promise<{ answer: string; connection_id: string }>;
  disconnect: (id: string) => Promise<unknown>;
  transcript: (item: LiveTranscript) => void;
  state: (state: LiveState, busy: boolean) => void; error: (code: string) => void;
};

// The transport is injectable so cancellation and late permission grants can be tested
// without recording a user's microphone or making paid requests.
export class RealtimeVoice {
  private options: LiveOptions;
  private epoch = 0;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private stream: MediaStream | null = null;
  private connection = '';
  private closing: Promise<unknown> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending = new Set<string>();
  private positions = new Map<string, number>();
  private seen = new Set<string>();
  private status: LiveState = 'idle';
  private userSpeaking = false;
  constructor(options: LiveOptions) { this.options = options; }
  private update(state = this.status) {
    this.status = state;
    this.options.state(state, this.userSpeaking || this.pending.size > 0 || ['connecting', 'thinking', 'speaking'].includes(state));
  }
  async stop() {
    this.epoch++;
    if (this.pending.size || this.userSpeaking) this.options.error('unfinished');
    if (this.timer) clearTimeout(this.timer); this.timer = null;
    this.stream?.getTracks().forEach(track => track.stop()); this.stream = null;
    if (this.dc) { this.dc.onmessage = this.dc.onopen = this.dc.onerror = null; this.dc.close(); this.dc = null; }
    if (this.pc) { this.pc.ontrack = this.pc.onconnectionstatechange = null; this.pc.close(); this.pc = null; }
    this.options.audio.pause(); this.options.audio.srcObject = null;
    const id = this.connection; this.pending.clear(); this.userSpeaking = false;
    this.update('paused');
    if (id) this.closing = this.options.disconnect(id);
    await this.closing;
    if (this.connection === id) this.connection = '';
  }
  private fail(code: string) { void this.stop().catch(() => undefined); this.options.error(code); }
  async start(language: 'th' | 'en', history: { role: 'user' | 'assistant'; text: string }[] = []) {
    const stopping = this.stop(); const epoch = this.epoch;
    await stopping; if (epoch !== this.epoch) return;
    this.positions.clear(); this.seen.clear(); this.options.error(''); this.update('connecting');
    // A bounded setup timeout also handles a permission request left unanswered.
    this.timer = setTimeout(() => this.fail('connection'), 40000);
    try {
      const stream = await this.options.media();
      if (epoch !== this.epoch) { stream.getTracks().forEach(track => track.stop()); return; }
      this.stream = stream;
      const pc = this.options.peer(); this.pc = pc;
      stream.getTracks().forEach(track => { track.enabled = false; pc.addTrack(track, stream); });
      pc.ontrack = event => {
        if (epoch !== this.epoch) return;
        this.options.audio.srcObject = event.streams[0];
        void this.options.audio.play().catch(() => this.fail('playback'));
      };
      pc.onconnectionstatechange = () => {
        if (epoch === this.epoch && ['failed', 'disconnected'].includes(pc.connectionState)) this.fail('connection');
      };
      const dc = pc.createDataChannel('oai-events'); this.dc = dc;
      let ready = false;
      dc.onerror = () => { if (epoch === this.epoch) this.fail('connection'); };
      dc.onmessage = event => {
        if (epoch !== this.epoch) return;
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'session.created' && !ready) {
            ready = true;
            if (this.timer) clearTimeout(this.timer);
            this.timer = setTimeout(() => { this.fail('time-limit'); }, 10 * 60 * 1000);
            for (const item of history.slice(-40)) dc.send(JSON.stringify({ type: 'conversation.item.create', item: {
              type: 'message', role: item.role, content: [{ type: item.role === 'user' ? 'input_text' : 'output_text', text: item.text }],
            } }));
            dc.send(JSON.stringify({ type: 'response.create', response: { instructions: history.length
              ? `Briefly welcome the person back in ${language === 'th' ? 'Thai' : 'English'} and invite them to continue. Do not repeat private details.`
              : `Introduce yourself briefly as an AI care companion in ${language === 'th' ? 'Thai' : 'English'} and ask how the person feels.` } }));
            stream.getTracks().forEach(track => { track.enabled = true; });
            this.update('thinking');
          }
          this.event(data);
        } catch { this.fail('connection'); }
      };
      const offer = await pc.createOffer(); if (epoch !== this.epoch) return;
      await pc.setLocalDescription(offer); if (epoch !== this.epoch) return;
      // Include gathered candidates when possible. SDP still contains the ICE
      // credentials when the browser uses trickle gathering.
      if (pc.iceGatheringState !== 'complete') await new Promise<void>(resolve => {
        const timer = setTimeout(done, 1500);
        function done() { clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', changed); resolve(); }
        function changed() { if (pc.iceGatheringState === 'complete') done(); }
        pc.addEventListener('icegatheringstatechange', changed);
      });
      if (epoch !== this.epoch) return;
      const result = await this.options.connect(pc.localDescription?.sdp || offer.sdp || '', language);
      if (epoch !== this.epoch) { await this.options.disconnect(result.connection_id); return; }
      this.connection = result.connection_id;
      await pc.setRemoteDescription({ type: 'answer', sdp: result.answer });
    } catch (error) {
      if (epoch === this.epoch) this.fail(error instanceof Error ? (error.name === 'NotAllowedError' ? 'permission' : error.message) : 'connection');
    }
  }
  private event(data: { type: string; item_id?: string; transcript?: string; item?: { id?: string }; response?: { status?: string } }) {
    const id = data.item_id || data.item?.id;
    if (id && !this.positions.has(id)) this.positions.set(id, this.positions.size);
    if (data.type === 'input_audio_buffer.speech_started') { this.userSpeaking = true; this.update('listening'); }
    if (data.type === 'input_audio_buffer.speech_stopped') { this.userSpeaking = false; this.update('thinking'); }
    if (data.type === 'input_audio_buffer.committed' && id) { this.pending.add(id); this.update(); }
    if (data.type === 'output_audio_buffer.started') this.update('speaking');
    if (data.type === 'output_audio_buffer.stopped' || data.type === 'output_audio_buffer.cleared') this.update('listening');
    if (data.type === 'response.done' && data.response?.status === 'failed') this.fail('voice_unavailable');
    if (data.type === 'error') this.fail('voice_unavailable');
    if (data.type === 'conversation.item.input_audio_transcription.failed') { if (id) this.pending.delete(id); this.options.error('transcription'); this.update(); }
    const role = data.type === 'conversation.item.input_audio_transcription.completed' ? 'user' : data.type === 'response.output_audio_transcript.done' ? 'assistant' : null;
    if (role && id && this.connection) {
      if (role === 'user') this.pending.delete(id);
      if (!this.seen.has(id) && data.transcript?.trim()) {
        this.seen.add(id);
        this.options.transcript({ item_id: id, role, text: data.transcript.trim(), position: this.positions.get(id)!, connection_id: this.connection });
      }
      this.update();
    }
  }
}
