'use client';
import { useEffect, useRef, useState } from 'react';
import { companionCall, COMPANION_SESSION, CARE_WORDS, type Conversation, type CareReport, type Message } from '../../lib/companion';
import { useEntryLanguage } from '../../lib/entry-i18n';
import type { DemoSession } from '../../lib/demo-session';
import ReportView from './ReportView';
import VoicePanel, { VOICE_WORDS } from './VoicePanel';
import type { VoiceConversation } from '../../lib/voice-conversation';
import RealtimePanel, { LIVE_WORDS } from './RealtimePanel';
import type { RealtimeVoice } from '../../lib/realtime-voice';
import BrandLogo from '../brand/BrandLogo';
import { REPORT_WORDS } from '../../lib/care-overview';
import { AI_REPORT_WORDS } from './AIReportSummary';

export default function CompanionChat({ person, onBack }: { person: DemoSession; onBack: () => void }) {
  const { lang } = useEntryLanguage(); const t = CARE_WORDS[lang];
  const [chat, setChat] = useState<Conversation | null>(null);
  const [report, setReport] = useState<CareReport | null>(null);
  const [onlineAvailable, setOnlineAvailable] = useState(false);
  const [online, setOnline] = useState(false);
  const [consent, setConsent] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [pending, setPending] = useState('');
  const pendingRef = useRef('');
  const voice = useRef<VoiceConversation | null>(null);
  const live = useRef<RealtimeVoice | null>(null);
  const [liveBusy, setLiveBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sharing, setSharing] = useState(false);
  const [kept, setKept] = useState(false);
  const [draft, setDraft] = useState('');
  const request = useRef<string | null>(null);
  const startId = useRef<string | null>(null);
  const inFlight = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    // Live AI voice is opt-in: it stays off even when available, so Start is never held back by the consent box.
    void companionCall<{ realtime_available: boolean }>('/status').then(info => { if (active) setOnlineAvailable(info.realtime_available); }).catch(() => undefined);
    const restore = async () => {
      try {
        const id = sessionStorage.getItem(COMPANION_SESSION);
        if (id) { const saved = await companionCall<Conversation>(`/sessions/${encodeURIComponent(id)}`); if (active) {
          if (saved.name === person.name) { setChat(saved); setReport(saved.report || null); }
          else sessionStorage.removeItem(COMPANION_SESSION);
        } }
      } catch { if (active) setError('request_failed'); }
      finally { if (active) setRestoring(false); }
    };
    void restore(); return () => { active = false; };
  }, [person.name]);
  useEffect(() => { if (chat?.messages.length) bottom.current?.scrollIntoView({ block: 'nearest' }); }, [chat?.messages.length]);
  async function start() {
    if (inFlight.current || (online && !consent)) return;
    inFlight.current = true; setBusy(true); setError(''); startId.current ||= crypto.randomUUID();
    try {
      const result = await companionCall<Conversation>('/sessions', 'POST', { language: lang, name: person.name, client_id: startId.current, online_consent: online && consent, realtime: online && consent });
      setChat(result); setReport(null); sessionStorage.setItem(COMPANION_SESSION, result.id);
      void companionCall('/prompt', 'POST', { action: 'accept' }).catch(() => undefined);
    } catch (e) { setError(e instanceof Error ? e.message : 'request_failed'); }
    finally { inFlight.current = false; setBusy(false); }
  }
  async function send(content: string): Promise<string> {
    content = content.trim();
    if (!chat || !content || inFlight.current) throw new Error('busy');
    if (pendingRef.current !== content) request.current = null;
    pendingRef.current = content; setPending(content);
    inFlight.current = true; setBusy(true); setError(''); request.current ||= crypto.randomUUID();
    try {
      const result = await companionCall<{ messages: Message[] }>(`/sessions/${chat.id}/messages`, 'POST', { text: content, client_id: request.current, language: lang });
      setChat({ ...chat, messages: result.messages }); setPending(''); pendingRef.current = ''; request.current = null;
      return result.messages.filter(message => message.role === 'assistant').at(-1)?.text || '';
    } catch (e) { setError(e instanceof Error ? e.message : 'request_failed'); throw e; }
    finally { inFlight.current = false; setBusy(false); }
  }
  /** Typed turn (text box or a quick phrase): the same scripted /messages call the voice panel uses. */
  async function sendTyped(content: string) {
    if (!content.trim()) return;
    try { await send(content); setDraft(''); } catch { /* error shown above; the draft is kept */ }
  }
  async function finish() {
    if (!chat || inFlight.current || liveBusy) return;
    voice.current?.pause();
    inFlight.current = true; setBusy(true); setError('');
    try {
      if (chat.mode === 'realtime') { await live.current?.stop(); await companionCall(`/sessions/${chat.id}/realtime/stop`, 'POST'); }
      const summary = await companionCall<CareReport>(`/sessions/${chat.id}/report`, 'POST'); setReport(summary); setChat({ ...chat, ended_at: summary.created_at });
    }
    catch (e) { setError(e instanceof Error ? e.message : 'request_failed'); }
    finally { inFlight.current = false; setBusy(false); }
  }
  async function share() {
    if (!report || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError('');
    try { setReport(await companionCall<CareReport>(`/reports/${report.id}/share`, 'POST', { confirm: true, share_transcript: true })); setSharing(false); }
    catch { setError('request_failed'); } finally { inFlight.current = false; setBusy(false); }
  }
  function reset() { voice.current?.pause(); void live.current?.stop().catch(() => undefined); setLiveBusy(false); setChat(null); setReport(null); setSharing(false); setKept(false); setError(''); setPending(''); pendingRef.current = ''; startId.current = null; request.current = null; try { sessionStorage.removeItem(COMPANION_SESSION); } catch { /* no persisted session */ } }
  const errorText = error === 'model_unavailable' ? t.modelError : error === 'no_patient_messages' ? t.emptyReport : error === 'session_limit' ? t.limit : t.error;
  return <div className="ai-page" lang={lang}>
    <div className="ai-top"><button className="ai-link" onClick={onBack}>← {t.back}</button><BrandLogo size="small"/></div>
    <p className="ai-eyebrow">{t.nurse}</p><h1>{report ? t.summary : t.title}</h1><p className="ai-intro">{t.intro}</p>
    {error && <p role="alert" className="ai-error">{errorText}</p>}
    {restoring ? <p role="status">{t.starting}</p> : report ? <>
      <ReportView report={report} lang={lang} messages={chat?.messages}/>
      {report.ai_summary_status === 'unavailable' && !report.shared_at && <button className="ai-secondary" disabled={busy} onClick={() => void finish()}>{busy ? AI_REPORT_WORDS[lang].generating : AI_REPORT_WORDS[lang].retry}</button>}
      {report.shared_at && <p className="ai-success" role="status">✓ {t.shared}</p>}
      {sharing ? <section className="ai-confirm"><p>{t.shareConfirm}</p><button className="ai-primary" disabled={busy} onClick={() => void share()}>{t.confirm}</button><button className="ai-link" disabled={busy} onClick={() => setSharing(false)}>{t.cancel}</button></section> : !report.shared_at ? <>
        <button className="ai-primary" onClick={() => { setSharing(true); setKept(false); }}>{t.share}</button><button className="ai-secondary" onClick={() => setKept(true)}>{t.keep}</button>
        {kept && <p role="status">{t.privateSaved}</p>}
      </> : !report.transcript_shared_at ? <button className="ai-secondary" onClick={() => setSharing(true)}>{REPORT_WORDS[lang].shareMore}</button> : null}
      <button className="ai-secondary" disabled={busy} onClick={reset}>{t.newChat}</button>
    </> : !chat ? <section className="ai-start">
      <span className="ai-heart" aria-hidden="true">♡</span><h2>{t.consentTitle}</h2><p>{t.introNote}</p><p className="ai-fine">{onlineAvailable && online ? LIVE_WORDS[lang].privacy : t.modeNote}</p>
      {onlineAvailable ? <><label className="ai-option"><input type="checkbox" checked={online} onChange={e => { setOnline(e.target.checked); startId.current = null; }}/>{LIVE_WORDS[lang].choice}</label>{online && <label className="ai-option"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/>{LIVE_WORDS[lang].consent}</label>}</> : <p className="ai-fine">{LIVE_WORDS[lang].missing}</p>}
      <button className="ai-primary" disabled={busy || (online && !consent)} onClick={() => void start()}>{busy ? t.starting : t.start}</button><p className="ai-fine">{t.private}</p>
    </section> : <>
      <div className="ai-mode">{chat.mode === 'realtime' ? LIVE_WORDS[lang].mode : chat.mode === 'openai' ? t.online : t.demo}</div><p className="ai-fine">{chat.mode === 'scripted' ? t.modeNote : t.introNote}</p>
      {!chat.ended_at && <>
        {chat.mode === 'realtime' ? <RealtimePanel sessionId={chat.id} lang={lang} messages={chat.messages} onMessages={messages => setChat(current => current?.id === chat.id ? { ...current, messages } : current)} onBusy={setLiveBusy} onController={controller => { live.current = controller; }}/>
          : <VoicePanel lang={lang} lastReply={chat.messages.filter(message => message.role === 'assistant').at(-1)?.text || ''} onReply={send} disabled={busy || !!pending} onController={controller => { voice.current = controller; }}/>}
        {chat.messages.some(message => message.role === 'assistant') && <div className="ai-spoken-reply" aria-live="polite"><span>{t.nurse}</span><p>{chat.messages.filter(message => message.role === 'assistant').at(-1)?.text}</p></div>}
        {chat.mode !== 'realtime' && <form className="ai-input ai-type" onSubmit={e => { e.preventDefault(); void sendTyped(draft); }}>
          <label htmlFor="ai-type-box" className="ai-fine">{t.typeTitle}</label>
          <textarea id="ai-type-box" rows={2} maxLength={2000} value={draft} placeholder={t.placeholder} onChange={e => setDraft(e.target.value)} disabled={busy}/>
          <button className="ai-primary" type="submit" disabled={busy || !!pending || !draft.trim()}>{busy ? t.sending : t.send}</button>
          {!chat.messages.some(message => message.role === 'user') && <div className="ai-quick" aria-label={t.quickTitle}>{t.quick.map(phrase => <button type="button" key={phrase} disabled={busy || !!pending} onClick={() => void sendTyped(phrase)}>{phrase}</button>)}</div>}
        </form>}
        {pending && !busy && <div className="ai-confirm"><p>{VOICE_WORDS[lang].heard}: {pending}</p><button className="ai-secondary" onClick={() => { void send(pending).catch(() => undefined); }}>{VOICE_WORDS[lang].retry}</button></div>}
      </>}
      <details className="ai-transcript"><summary>{VOICE_WORDS[lang].transcript}</summary><div className="ai-messages">{chat.messages.map(message => <div className={`ai-message ${message.role}`} key={message.id}><span>{message.role === 'assistant' ? t.nurse : person.name}</span><p>{message.text}</p></div>)}<div ref={bottom}/></div></details>
      <button className="ai-secondary" disabled={busy || liveBusy || !!pending || !chat.messages.some(m => m.role === 'user')} onClick={() => void finish()}>{busy ? t.generating : t.finish}</button><p className="ai-fine">{t.private}</p>
      <button className="ai-link" disabled={busy || liveBusy} onClick={reset}>{t.newChat}</button>
    </>}
  </div>;
}
