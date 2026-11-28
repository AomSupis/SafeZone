import type { CareReport } from '../../lib/companion';
import { REPORT_WORDS } from '../../lib/care-overview';

export const AI_REPORT_WORDS = {
  en: { label: 'AI conversation summary', observations: 'What they shared', followUp: 'Suggested follow-up',
    unavailable: 'AI summary could not be generated. The recorded replies are still available below.', retry: 'Try AI summary again',
    generating: 'Preparing your AI summary…' },
  th: { label: 'สรุปบทสนทนาโดย AI', observations: 'สิ่งที่เจ้าตัวเล่า', followUp: 'ข้อเสนอแนะในการติดตาม',
    unavailable: 'ยังสร้างสรุปด้วย AI ไม่สำเร็จ แต่ยังดูคำตอบที่บันทึกไว้ด้านล่างได้ค่ะ', retry: 'ลองสร้างสรุปด้วย AI อีกครั้ง',
    generating: 'กำลังเตรียมสรุปบทสนทนาด้วย AI…' },
};

export default function AIReportSummary({ report, lang }: { report: CareReport; lang: 'en' | 'th' }) {
  const summary = report.ai_summary;
  if (report.ai_summary_status !== 'ready' || !summary) return null;
  const t = AI_REPORT_WORDS[lang]; const words = REPORT_WORDS[lang];
  return <section className="ai-overall ai-generated-summary" aria-label={t.label}>
    <p className="ai-fine">{t.label}</p>
    <h2>{words.overall}</h2>
    <p className="ai-overall-narrative">{summary.overall[lang]}</p>
    {summary.observations.length > 0 && <div><h3>{t.observations}</h3><ul>{summary.observations.map((item, i) => <li key={i}>{item[lang]}</li>)}</ul></div>}
    {summary.follow_up.length > 0 && <div><h3>{t.followUp}</h3><ul>{summary.follow_up.map((item, i) => <li key={i}>{item[lang]}</li>)}</ul></div>}
    {summary.unknown.length > 0 && <p className="ai-fine"><strong>{words.unknown}: </strong>{summary.unknown.map(item => item[lang]).join(' · ')}</p>}
    <p className="ai-overall-note">{words.scope}</p>
  </section>;
}
