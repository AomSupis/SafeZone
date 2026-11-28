'use client';
import { useEffect, useState } from 'react';
import { CARE_WORDS, companionCall, type CareReport, type Message } from '../../lib/companion';
import { REPORT_WORDS, conversationTitle } from '../../lib/care-overview';
import { PATIENT_TZ } from '../../lib/caregiver/config';
import { LIVE_WORDS } from './RealtimePanel';
import ConversationThread from './ConversationThread';
import BrandLogo from '../brand/BrandLogo';
import LanguageSwitch from '../entry/LanguageSwitch';

export default function ConversationDetail({ report, lang, onLang, onBack, onReview, reviewing }: {
  report: CareReport; lang: 'en' | 'th'; onLang: (lang: 'en' | 'th') => void;
  onBack: () => void; onReview: () => void; reviewing: boolean;
}) {
  const t = CARE_WORDS[lang]; const words = REPORT_WORDS[lang];
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [error, setError] = useState(false); const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!report.transcript_shared_at) return;
    let active = true; setError(false);
    void companionCall<{ messages: Message[] }>(`/reports/${report.id}/conversation`).then(data => { if (active) setMessages(data.messages); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [report.id, report.transcript_shared_at, retry]);
  return <div className="ai-page ai-conversation-detail" lang={lang}>
    <div className="ai-top"><button className="ai-link" onClick={onBack}>← {t.back}</button><BrandLogo size="small"/><LanguageSwitch lang={lang} onChange={onLang}/></div>
    <h1>{conversationTitle(report, lang)}</h1>
    <p className="ai-detail-byline">{report.name} · <time dateTime={report.created_at}>{new Date(report.created_at).toLocaleString(lang === 'th' ? 'th-TH' : 'en-GB', { timeZone: PATIENT_TZ, dateStyle: 'medium', timeStyle: 'short' })}</time></p>
    {report.transcript_shared_at ? messages ? <ConversationThread messages={messages} name={report.name} lang={lang}/>
      : error ? <p className="ai-error" role="alert">{words.failed} <button className="ai-link" onClick={() => setRetry(value => value + 1)}>{words.retry}</button></p> : <p role="status">{words.loading}</p>
      : <section className="ai-shared-notes"><h2>{words.sharedNotes}</h2><ul>{report.evidence.map(item => <li key={item.message_id}>{item.quote}</li>)}</ul></section>}
    <details className="ai-record-info"><summary>{words.about}</summary>
      <p>{report.mode === 'realtime' ? LIVE_WORDS[lang].mode : report.mode === 'openai' ? t.online : t.demo} · {report.patient_turns} {t.replies}</p>
      {!report.transcript_shared_at && <p>{words.summaryOnly}</p>}<p>{words.scope}</p>
    </details>
    <div className="ai-detail-review">{report.reviewed_at ? <span>{t.reviewed}</span> : <button className="ai-secondary" disabled={reviewing} onClick={onReview}>{t.review}</button>}</div>
  </div>;
}
