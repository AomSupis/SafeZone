import { CARE_WORDS, type CareReport } from '../../lib/companion';
import { conversationTitle, excerpt } from '../../lib/care-overview';
import { PATIENT_TZ } from '../../lib/caregiver/config';

export default function ConversationHistoryItem({ report, lang, onOpen }: {
  report: CareReport; lang: 'en' | 'th'; onOpen: () => void;
}) {
  return <button type="button" className="ai-conversation-row" onClick={onOpen}>
    <time dateTime={report.created_at}>{new Date(report.created_at).toLocaleTimeString(lang === 'th' ? 'th-TH' : 'en-GB', { timeZone: PATIENT_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</time>
    <span className="ai-conversation-row-copy"><strong>{conversationTitle(report, lang)}</strong><span>{excerpt(report.evidence[0]?.quote || report.name, 120)}</span></span>
    <span className="ai-conversation-row-end">{!report.reviewed_at && <span className="ai-unread-dot"><span className="ai-sr">{CARE_WORDS[lang].unreviewed}</span></span>}<span aria-hidden="true">&rsaquo;</span></span>
  </button>;
}
