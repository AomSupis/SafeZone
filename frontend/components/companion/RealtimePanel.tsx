'use client';
import { useEffect, useRef, useState } from 'react';
import { companionCall, type Message } from '../../lib/companion';
import { RealtimeVoice, type LiveState, type LiveTranscript } from '../../lib/realtime-voice';

export const LIVE_WORDS = {
  en: {
    mode: 'Live AI voice', choice: 'Use live AI voice',
    consent: 'I agree to send my microphone audio and this conversation to OpenAI for replies and a summary. API usage is paid. The voice is AI-generated.',
    privacy: 'Audio goes to OpenAI during the call. SafeZone saves transcripts for your review, not audio recordings.',
    missing: 'Live voice needs an API key on this computer. You can try the scripted demo for now.',
    start: 'Start talking', pause: 'End voice call', idle: 'Ready when you are.', paused: 'Call ended · microphone off',
    connecting: 'Connecting your voice…', listening: 'I’m listening…', thinking: 'Let me think…', speaking: 'Your companion is speaking…',
    unsupported: 'Voice calls require microphone access on HTTPS or localhost and a browser with WebRTC.',
    permission: 'Allow microphone access in your browser’s site settings, then try again.',
    connection: 'Could not connect. Check your internet connection and try again.',
    key: 'The API key was rejected. Check the key and project access on this computer.', quota: 'API quota or rate limit reached. Check the API account before retrying.',
    config: 'The voice model or settings were rejected. Check the backend configuration.',
    playback: 'Audio playback was blocked. Allow site audio, then start the call again.',
    save: 'Some transcripts have not been saved. The call has stopped. Retry saving before reviewing a summary.', retry: 'Retry saving transcripts',
    transcription: 'A spoken turn could not be transcribed. Please say it again; it will not appear in the summary.',
    unfinished: 'The call stopped during a turn. The last words may not be in the transcript. Please review it before sharing.',
    limit: 'This demo call ended after 10 minutes. You can start another call.',
    review: 'Speech transcription can contain mistakes. Check the quoted words before sharing.',
  },
  th: {
    mode: 'AI สนทนาด้วยเสียงสด', choice: 'ใช้ AI สนทนาด้วยเสียงสด',
    consent: 'ฉันยินยอมให้ส่งเสียงไมโครโฟนและบทสนทนานี้ไปยัง OpenAI เพื่อตอบกลับและจัดทำสรุป มีค่าใช้ API และเสียงผู้ช่วยเป็นเสียงที่ AI สร้าง',
    privacy: 'ระหว่างคุย เสียงจะส่งไปยัง OpenAI SafeZone บันทึกข้อความถอดเสียงให้คุณทบทวน ไม่ได้บันทึกไฟล์เสียง',
    missing: 'เสียงสดต้องตั้งค่า API key บนคอมพิวเตอร์นี้ก่อน ตอนนี้ลองโหมดสาธิตด้วยบทสนทนาที่กำหนดไว้ได้ค่ะ',
    start: 'เริ่มคุยด้วยเสียง', pause: 'จบสายสนทนา', idle: 'พร้อมฟังเมื่อคุณพร้อมค่ะ', paused: 'จบสายแล้ว · ปิดไมโครโฟนแล้ว',
    connecting: 'กำลังเชื่อมต่อเสียง…', listening: 'กำลังฟังคุณอยู่ค่ะ…', thinking: 'ขอคิดสักครู่นะคะ…', speaking: 'ผู้ช่วยกำลังพูด…',
    unsupported: 'ต้องใช้เบราว์เซอร์ที่รองรับ WebRTC อนุญาตไมโครโฟน และเปิดผ่าน HTTPS หรือ localhost',
    permission: 'โปรดอนุญาตใช้ไมโครโฟนในการตั้งค่าเว็บไซต์ของเบราว์เซอร์แล้วลองอีกครั้ง',
    connection: 'เชื่อมต่อไม่ได้ โปรดตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง',
    key: 'API key ถูกปฏิเสธ โปรดตรวจสอบคีย์และสิทธิ์ของโปรเจกต์บนคอมพิวเตอร์นี้', quota: 'โควตาหรืออัตราเรียกใช้ API ถึงขีดจำกัด โปรดตรวจสอบบัญชีก่อนลองใหม่',
    config: 'โมเดลหรือการตั้งค่าเสียงถูกปฏิเสธ โปรดตรวจสอบการตั้งค่าฝั่งเซิร์ฟเวอร์',
    playback: 'เบราว์เซอร์บล็อกการเล่นเสียง โปรดอนุญาตเสียงเว็บไซต์แล้วเริ่มสายใหม่',
    save: 'ข้อความถอดเสียงบางส่วนยังไม่ถูกบันทึก จึงหยุดสายแล้ว โปรดลองบันทึกอีกครั้งก่อนดูสรุป', retry: 'ลองบันทึกข้อความถอดเสียงอีกครั้ง',
    transcription: 'ถอดเสียงช่วงหนึ่งไม่ได้ กรุณาพูดอีกครั้ง ช่วงนั้นจะไม่ปรากฏในสรุป',
    unfinished: 'สายหยุดระหว่างพูด คำพูดล่าสุดอาจยังไม่อยู่ในข้อความถอดเสียง โปรดทบทวนก่อนแบ่งปัน',
    limit: 'สายสาธิตจบเมื่อครบ 10 นาที เริ่มสายใหม่ได้ค่ะ',
    review: 'การถอดเสียงอาจผิดพลาด โปรดตรวจคำพูดที่ยกมาก่อนแบ่งปัน',
  },
};

export default function RealtimePanel({ sessionId, lang, messages, onMessages, onBusy, onController }: {
  sessionId: string; lang: 'en' | 'th'; messages: Message[]; onMessages: (messages: Message[]) => void;
  onBusy: (busy: boolean) => void; onController: (voice: RealtimeVoice | null) => void;
}) {
  const t = LIVE_WORDS[lang]; const [state, setState] = useState<LiveState>('idle');
  const [error, setError] = useState(''); const [unsaved, setUnsaved] = useState(false);
  const [supported, setSupported] = useState(false);
  const voice = useRef<RealtimeVoice | null>(null); const audio = useRef<HTMLAudioElement>(null);
  const queue = useRef<LiveTranscript[]>([]); const flushing = useRef<Promise<void> | null>(null);
  const liveBusy = useRef(false); const alive = useRef(false); const history = useRef(messages); history.current = messages;
  const previousLang = useRef(lang);
  const callbacks = useRef({ onMessages, onBusy, onController }); callbacks.current = { onMessages, onBusy, onController };
  const key = `safezone.voice.unsaved.${sessionId}`;
  const path = `/sessions/${sessionId}/realtime`;
  function saveQueue() { try { sessionStorage.setItem(key, JSON.stringify(queue.current)); } catch { /* queue remains in memory */ } }
  function updateBusy() { if (alive.current) callbacks.current.onBusy(liveBusy.current || queue.current.length > 0); }
  function flush(): Promise<void> {
    if (flushing.current) return flushing.current;
    const operation = async () => {
      try {
        while (queue.current.length) {
          const result = await companionCall<{ messages: Message[] }>(path + '/transcript', 'POST', queue.current[0]);
          queue.current.shift(); saveQueue();
          if (alive.current) callbacks.current.onMessages(result.messages);
        }
        if (alive.current) { setUnsaved(false); setError(''); }
      } catch (e) {
        if (alive.current) { setUnsaved(true); setError(e instanceof Error && e.message === 'session_limit' ? 'session_limit' : 'save'); }
        void voice.current?.stop().catch(() => undefined);
        throw e;
      } finally { flushing.current = null; updateBusy(); }
    };
    flushing.current = Promise.resolve().then(operation); return flushing.current;
  }
  useEffect(() => {
    alive.current = true;
    setSupported(!!navigator.mediaDevices?.getUserMedia && !!window.RTCPeerConnection && window.isSecureContext);
    try { const stored = JSON.parse(sessionStorage.getItem(key) || '[]'); if (Array.isArray(stored)) queue.current = stored; } catch { /* no saved queue */ }
    const controller = new RealtimeVoice({
      media: () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }),
      peer: () => new RTCPeerConnection(), audio: audio.current!,
      connect: async (offer, language) => {
        // Recover a connection left behind by a closed/reloaded tab before reconnecting.
        await companionCall(path + '/stop', 'POST');
        return companionCall(path + '/connect', 'POST', { offer, language, consent: true });
      },
      disconnect: id => companionCall(path + `/${id}/stop`, 'POST'),
      state: (next, busy) => { liveBusy.current = busy; if (alive.current) { setState(next); updateBusy(); } },
      error: code => { if (alive.current) setError(code); },
      transcript: item => { queue.current.push(item); saveQueue(); updateBusy(); void flush().catch(() => undefined); },
    });
    voice.current = controller; callbacks.current.onController(controller);
    if (queue.current.length) { setUnsaved(true); updateBusy(); void flush().catch(() => undefined); }
    const hidden = () => { if (document.hidden) void controller.stop().catch(() => { if (alive.current) setError('connection'); }); };
    document.addEventListener('visibilitychange', hidden);
    return () => { alive.current = false; void controller.stop().catch(() => undefined); callbacks.current.onController(null); callbacks.current.onBusy(false); document.removeEventListener('visibilitychange', hidden); };
    // All callbacks read refs; changing language stops the existing connection below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);
  useEffect(() => { if (lang !== previousLang.current) { previousLang.current = lang; void voice.current?.stop().catch(() => undefined); } }, [lang]);
  const active = !['idle', 'paused'].includes(state);
  const message = error === 'voice_key_rejected' ? t.key : error === 'voice_quota' || error === 'voice_rate_limit' ? t.quota : error === 'voice_configuration' ? t.config : error === 'permission' ? t.permission : error === 'playback' ? t.playback : error === 'save' ? t.save : error === 'transcription' ? t.transcription : error === 'unfinished' ? t.unfinished : error === 'time-limit' ? t.limit : error === 'session_limit' ? (lang === 'th' ? 'บทสนทนาเต็มแล้ว โปรดดูสรุป' : 'This conversation is full. Please review your summary.') : error ? t.connection : '';
  return <section className="ai-voice" aria-label={t.mode}>
    <audio ref={audio} autoPlay playsInline/>
    <div className={`ai-voice-orb ${state}`} aria-hidden="true"><svg viewBox="0 0 48 48"><rect x="18" y="7" width="12" height="23" rx="6"/><path d="M12 23v2a12 12 0 0 0 24 0v-2M24 37v7M17 44h14"/></svg></div>
    <p className="ai-voice-status" role="status">{t[state]}</p>
    {supported ? <button className="ai-primary" disabled={!active && unsaved} onClick={() => {
      if (active) void voice.current?.stop().catch(() => setError('connection'));
      else void voice.current?.start(lang, history.current).catch(() => setError('connection'));
    }}>{active ? t.pause : t.start}</button> : <p>{t.unsupported}</p>}
    {message && <p className="ai-error" role="alert">{message}</p>}
    {unsaved && <button className="ai-secondary" onClick={() => { void flush().catch(() => undefined); }}>{t.retry}</button>}
    <p className="ai-fine">{t.privacy}</p>
  </section>;
}
