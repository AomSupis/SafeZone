'use client';
import { useEffect, useRef, useState } from 'react';
import { VoiceConversation, speechLocale, type Recognition, type VoiceState } from '../../lib/voice-conversation';

export const VOICE_WORDS = {
  en: {
    title: 'Let’s talk', start: 'Start voice conversation', resume: 'Continue talking', pause: 'Pause conversation',
    idle: 'Tap to begin. I’ll speak first, then listen.', listening: 'I’m listening…', thinking: 'Let me think…', speaking: 'Your companion is speaking…', paused: 'Paused · microphone off',
    privacy: 'Allow microphone access to talk. Your browser’s speech service may process audio. Only the transcript is saved in this demo.',
    unsupported: 'Voice recognition is unavailable in this browser. Open this page in a browser that supports speech recognition, such as Chrome.',
    denied: 'Microphone access is blocked. Allow it in your browser’s site settings, then try again.',
    noSpeech: 'I didn’t catch that. Tap Continue talking and try again.',
    unavailable: 'Voice recognition could not start. Check your microphone and connection, then try again.',
    speechError: 'I couldn’t read that aloud. You can see the reply below or tap Microphone only to continue.',
    long: 'That was a long turn. Please try a shorter sentence.', mic: 'Microphone only', heard: 'What I heard',
    transcript: 'View conversation', retry: 'Retry this spoken message',
  },
  th: {
    title: 'มาคุยกันนะคะ', start: 'เริ่มคุยด้วยเสียง', resume: 'คุยต่อ', pause: 'พักการสนทนา',
    idle: 'แตะเพื่อเริ่ม ฉันจะพูดก่อน แล้วรอฟังคุณค่ะ', listening: 'กำลังฟังคุณอยู่ค่ะ…', thinking: 'ขอคิดสักครู่นะคะ…', speaking: 'ผู้ช่วยกำลังพูด…', paused: 'พักอยู่ · ปิดไมโครโฟนแล้ว',
    privacy: 'อนุญาตใช้ไมโครโฟนเพื่อพูดคุย บริการเสียงของเบราว์เซอร์อาจประมวลผลเสียง โหมดสาธิตบันทึกเฉพาะข้อความถอดเสียง',
    unsupported: 'เบราว์เซอร์นี้ไม่รองรับการรู้จำเสียง โปรดเปิดในเบราว์เซอร์ที่รองรับ เช่น Chrome',
    denied: 'ไมโครโฟนถูกบล็อก โปรดอนุญาตในการตั้งค่าเว็บไซต์ของเบราว์เซอร์แล้วลองอีกครั้ง',
    noSpeech: 'เมื่อกี้ฟังไม่ชัดค่ะ แตะคุยต่อแล้วลองอีกครั้งนะคะ',
    unavailable: 'เริ่มรับเสียงไม่ได้ โปรดตรวจสอบไมโครโฟนและการเชื่อมต่อแล้วลองอีกครั้ง',
    speechError: 'อ่านออกเสียงไม่ได้ ดูคำตอบด้านล่างหรือแตะเฉพาะไมโครโฟนเพื่อคุยต่อได้ค่ะ',
    long: 'ข้อความยาวเกินไป ลองพูดสั้นลงอีกนิดนะคะ', mic: 'เฉพาะไมโครโฟน', heard: 'สิ่งที่ได้ยิน',
    transcript: 'ดูบทสนทนา', retry: 'ลองส่งข้อความเสียงนี้อีกครั้ง',
  },
};

type SpeechWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
export default function VoicePanel({ lang, lastReply, onReply, onController, disabled }: {
  lang: 'en' | 'th'; lastReply: string; onReply: (text: string) => Promise<string>;
  onController: (controller: VoiceConversation | null) => void; disabled: boolean;
}) {
  const t = VOICE_WORDS[lang];
  const [supported, setSupported] = useState<boolean | null>(null);
  const [state, setState] = useState<VoiceState>('idle');
  const [heard, setHeard] = useState(''); const [error, setError] = useState('');
  const controller = useRef<VoiceConversation | null>(null);
  const previousLang = useRef(lang);
  const reply = useRef(onReply); reply.current = onReply;
  const register = useRef(onController); register.current = onController;
  useEffect(() => {
    const Constructor = (window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition;
    setSupported(!!Constructor && !!window.speechSynthesis);
    if (!Constructor || !window.speechSynthesis) return;
    setState('idle'); setError(''); setHeard('');
    const voice = new VoiceConversation({
      recognize: () => new Constructor(), reply: text => reply.current(text), state: setState, transcript: setHeard, error: setError,
      speak: (text, language, done, failed) => {
        language = speechLocale(text, language);
        const utterance = new SpeechSynthesisUtterance(text); utterance.lang = language; utterance.rate = 0.9;
        const voices = window.speechSynthesis.getVoices();
        const matched = voices.find(voice => voice.lang.toLowerCase() === language.toLowerCase()) || voices.find(voice => voice.lang.startsWith(language.split('-')[0]));
        if (matched) utterance.voice = matched;
        utterance.onend = done; utterance.onerror = failed;
        window.speechSynthesis.speak(utterance);
        return () => { utterance.onend = utterance.onerror = null; window.speechSynthesis.cancel(); };
      },
    });
    controller.current = voice; register.current(voice);
    const visibility = () => { if (document.hidden) voice.pause(); };
    document.addEventListener('visibilitychange', visibility);
    return () => { voice.pause(); controller.current = null; register.current(null); document.removeEventListener('visibilitychange', visibility); };
  }, []);
  useEffect(() => { if (previousLang.current !== lang) { controller.current?.pause(); previousLang.current = lang; } }, [lang]);
  const active = state === 'listening' || state === 'thinking' || state === 'speaking';
  const errorText = error === 'not-allowed' || error === 'service-not-allowed' ? t.denied : error === 'no-speech' ? t.noSpeech : error === 'speech' ? t.speechError : error === 'too-long' ? t.long : error && error !== 'reply' ? t.unavailable : '';
  return <section className="ai-voice" aria-label={t.title}>
    <div className={`ai-voice-orb ${state}`} aria-hidden="true"><svg viewBox="0 0 48 48"><rect x="18" y="7" width="12" height="23" rx="6"/><path d="M12 23v2a12 12 0 0 0 24 0v-2M24 37v7M17 44h14"/></svg></div>
    <p className="ai-voice-status" role="status">{t[state]}</p>
    {supported === false ? <p role="alert">{t.unsupported}</p> : <>
      <button className="ai-primary" disabled={supported === null || (!active && disabled)} onClick={() => active ? controller.current?.pause() : controller.current?.start(lang === 'th' ? 'th-TH' : 'en-GB', lastReply)}>{active ? t.pause : state === 'idle' ? t.start : t.resume}</button>
      {error === 'speech' && <button className="ai-link" disabled={disabled} onClick={() => controller.current?.start(lang === 'th' ? 'th-TH' : 'en-GB')}>{t.mic}</button>}
    </>}
    {heard && <p className="ai-heard"><small>{t.heard}</small>{heard}</p>}
    {errorText && <p role="alert" className="ai-error">{errorText}</p>}
    <p className="ai-fine">{t.privacy}</p>
  </section>;
}
