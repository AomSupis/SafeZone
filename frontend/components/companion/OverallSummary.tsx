import { CARE_WORDS } from '../../lib/companion';
import { REPORT_WORDS, overviewNarrative, suggestedFollowup, type Overview } from '../../lib/care-overview';
export default function OverallSummary({ overview, lang, daily = false }: { overview: Overview; lang: 'en' | 'th'; daily?: boolean }) {
  const t = REPORT_WORDS[lang];
  return <section className="ai-overall">
    {daily && <div className="ai-overall-date"><span>{t.today}</span><span>{overview.date} · {overview.timezone}</span></div>}
    <h2>{t.overall}</h2>
    {overview.session_count ? <>
      {daily && <p className="ai-overall-basis">{t.basis(overview.session_count)} · {overview.patient_turns} {CARE_WORDS[lang].replies}</p>}
      <p className="ai-overall-narrative">{overviewNarrative(overview, lang)}</p>
      <p className="ai-overall-next"><strong>{t.next}</strong>{suggestedFollowup(overview.topics, lang)}</p>
      {overview.unknown.length > 0 && <p className="ai-fine"><strong>{t.unknown}: </strong>{overview.unknown.map(topic => CARE_WORDS[lang].topic[topic]).join(' · ')}</p>}
      <p className="ai-overall-note">{t.scope}</p>
    </> : <p>{t.emptyToday}</p>}
  </section>;
}
