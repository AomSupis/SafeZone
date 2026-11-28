'use client';
import { CARE_WORDS, type CareReport, type Message } from '../../lib/companion';
import { reportOverview, REPORT_WORDS } from '../../lib/care-overview';
import { LIVE_WORDS } from './RealtimePanel';
import OverallSummary from './OverallSummary';
import ConversationThread from './ConversationThread';
import AIReportSummary, { AI_REPORT_WORDS } from './AIReportSummary';

export default function ReportView({ report, lang, messages }: { report: CareReport; lang: 'en' | 'th'; messages?: Message[] }) {
  const t = CARE_WORDS[lang];
  return <div className="ai-report-preview">
    <p className="ai-mode">{report.mode === 'realtime' ? LIVE_WORDS[lang].mode : report.mode === 'openai' ? t.online : t.demo} · {report.patient_turns} {t.replies}</p>
    {report.ai_summary_status === 'ready' && report.ai_summary ? <AIReportSummary report={report} lang={lang}/> : <>
      {report.ai_summary_status === 'unavailable' && <p role="status" className="ai-fine">{AI_REPORT_WORDS[lang].unavailable}</p>}
      <OverallSummary overview={reportOverview(report)} lang={lang}/>
    </>}
    <details className="ai-transcript"><summary>{messages ? REPORT_WORDS[lang].preview : t.quotes}</summary>
      <ConversationThread lang={lang} name={report.name} messages={messages || report.evidence.map(item => ({ id: item.message_id, role: 'user', text: item.quote, created_at: item.at, engine: 'user' }))}/>
    </details>
  </div>;
}
