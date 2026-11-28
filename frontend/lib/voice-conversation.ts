export type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'paused';
// A language switch does not translate an earlier reply; read it with its own voice.
export function speechLocale(text: string, preferred: string) {
  return /[\u0E00-\u0E7F]/u.test(text) ? 'th-TH' : /[a-z]/i.test(text) ? 'en-GB' : preferred;
}
type RecognitionEvent = { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> };
export type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onend: (() => void) | null; onerror: ((event: { error: string }) => void) | null;
  start(): void; abort(): void;
};
type VoiceOptions = {
  recognize: () => Recognition;
  speak: (text: string, language: string, done: () => void, failed: () => void) => () => void;
  reply: (text: string) => Promise<string>;
  state: (state: VoiceState) => void;
  transcript: (text: string) => void;
  error: (code: string) => void;
};

// Each run owns its callbacks. Pausing invalidates pending recognition, speech and replies.
export class VoiceConversation {
  private epoch = 0;
  private active = false;
  private recognition: Recognition | null = null;
  private cancelSpeech: (() => void) | null = null;
  private language = 'en-GB';
  private options: VoiceOptions;
  constructor(options: VoiceOptions) { this.options = options; }
  pause() {
    this.active = false; this.epoch++;
    const recognition = this.recognition; this.recognition = null;
    if (recognition) {
      recognition.onresult = recognition.onend = recognition.onerror = null;
      recognition.abort();
    }
    this.cancelSpeech?.(); this.cancelSpeech = null;
    this.options.state('paused');
  }
  start(language: string, greeting = '') {
    this.pause(); this.active = true; this.language = language;
    this.options.error(''); this.options.transcript('');
    const epoch = this.epoch;
    if (greeting) this.say(greeting, epoch); else this.listen(epoch);
  }
  private fail(code: string) { this.pause(); this.options.error(code); }
  private say(text: string, epoch: number) {
    if (!this.active || epoch !== this.epoch) return;
    this.options.state('speaking');
    let completed = false;
    try {
      this.cancelSpeech = this.options.speak(text, this.language,
        () => { if (!completed && this.active && epoch === this.epoch) { completed = true; this.cancelSpeech = null; this.listen(epoch); } },
        () => { if (!completed && this.active && epoch === this.epoch) { completed = true; this.fail('speech'); } });
    } catch { this.fail('speech'); }
  }
  private listen(epoch: number) {
    if (!this.active || epoch !== this.epoch) return;
    let finalText = '';
    let ended = false;
    const finalIndexes = new Set<number>();
    try {
      const recognition = this.options.recognize(); this.recognition = recognition;
      recognition.lang = this.language; recognition.continuous = false; recognition.interimResults = true;
      recognition.onresult = event => {
        if (ended || !this.active || epoch !== this.epoch) return;
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (result.isFinal && !finalIndexes.has(i)) { finalText += result[0].transcript + ' '; finalIndexes.add(i); }
          else if (!result.isFinal) interim += result[0].transcript;
        }
        this.options.transcript((finalText + interim).trim());
      };
      recognition.onerror = event => {
        if (!ended && this.active && epoch === this.epoch) { ended = true; this.fail(event.error === 'no-speech' ? 'no-speech' : event.error); }
      };
      recognition.onend = () => {
        if (ended || !this.active || epoch !== this.epoch) return;
        ended = true;
        recognition.onresult = recognition.onend = recognition.onerror = null; this.recognition = null;
        const text = finalText.trim();
        if (!text) { this.fail('no-speech'); return; }
        if (text.length > 2000) { this.fail('too-long'); return; }
        this.options.state('thinking');
        void this.options.reply(text).then(reply => {
          if (this.active && epoch === this.epoch) { this.options.transcript(''); this.say(reply, epoch); }
        }).catch(() => { if (this.active && epoch === this.epoch) this.fail('reply'); });
      };
      this.options.state('listening'); recognition.start();
    } catch { this.fail('recognition'); }
  }
}
