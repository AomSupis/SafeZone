'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { companionCall, CARE_WORDS, type CareReport } from '../../lib/companion';
import { useEntryLanguage } from '../../lib/entry-i18n';
import { PATIENT_TZ } from '../../lib/caregiver/config';
import LanguageSwitch from '../entry/LanguageSwitch';
import { REPORT_WORDS, type Overview } from '../../lib/care-overview';
import OverallSummary from './OverallSummary';
import ConversationHistoryItem from './ConversationHistoryItem';
import ConversationDetail from './ConversationDetail';
import BrandLogo from '../brand/BrandLogo';

export default function CaregiverReports({ onBack }: { onBack: () => void }) {
  const { lang, setLang } = useEntryLanguage(); const t = CARE_WORDS[lang];
  const [reports, setReports] = useState<CareReport[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [overviewError, setOverviewError] = useState(false);
  const [loaded, setLoaded] = useState(false); const [error, setError] = useState(false);
  const [todayOnly, setTodayOnly] = useState(true); const [reviewing, setReviewing] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const listScroll = useRef(0);
  const [today, setToday] = useState('');
  const requestVersion = useRef(0);
  const day = (date: string) => new Intl.DateTimeFormat('en-CA', { timeZone: PATIENT_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(date));
  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    const [history, daily] = await Promise.allSettled([
      companionCall<{ reports: CareReport[] }>('/reports'),
      companionCall<Overview>(`/reports/overview?tz=${encodeURIComponent(PATIENT_TZ)}`),
    ]);
    if (version !== requestVersion.current) return;
    if (history.status === 'fulfilled') { setReports(history.value.reports); setError(false); } else setError(true);
    if (daily.status === 'fulfilled') { setOverview(daily.value); setToday(daily.value.date); setOverviewError(false); }
    else { setOverview(null); setOverviewError(true); setToday(day(new Date().toISOString())); }
    setLoaded(true);
  }, []);
  useEffect(() => { void refresh(); const timer = setInterval(() => void refresh(), 10000); return () => { requestVersion.current++; clearInterval(timer); }; }, [refresh]);
  async function review(id: string) {
    if (reviewing) return; setReviewing(id);
    try { const next = await companionCall<CareReport>(`/reports/${id}/review`, 'POST'); setReports(old => old.map(report => report.id === id ? next : report)); await refresh(); }
    catch { setError(true); } finally { setReviewing(null); }
  }
  const todaysReports = reports.filter(report => day(report.created_at) === today);
  const shown = todayOnly ? todaysReports : reports;
  const selected = reports.find(report => report.id === selectedId);
  const grouped = new Map<string, CareReport[]>();
  shown.forEach(report => { const key = day(report.created_at); grouped.set(key, [...(grouped.get(key) || []), report]); });
  function openConversation(id: string) { listScroll.current = window.scrollY; setSelectedId(id); window.scrollTo(0, 0); }
  function backToList() { setSelectedId(null); requestAnimationFrame(() => window.scrollTo(0, listScroll.current)); }
  if (selected) return <ConversationDetail key={selected.id} report={selected} lang={lang} onLang={setLang} onBack={backToList} reviewing={!!reviewing} onReview={() => void review(selected.id)}/>;
  return <div className="ai-page" lang={lang}>
    <div className="ai-top"><button className="ai-link" onClick={onBack}>← {t.back}</button><BrandLogo size="small"/><LanguageSwitch lang={lang} onChange={setLang}/></div>
    <h1>{t.reports}</h1><p className="ai-intro">{t.reportsIntro}</p>
    {overview ? <OverallSummary overview={overview} lang={lang} daily/> : overviewError ? <p className="ai-error" role="alert">{t.loadedError}</p> : <p role="status">{t.starting}</p>}
    <div className="ai-history-toolbar"><h2>{REPORT_WORDS[lang].history}</h2>
      <div className="ai-history-segments" role="group" aria-label={REPORT_WORDS[lang].filter}>
        <button aria-pressed={todayOnly} onClick={() => setTodayOnly(true)}>{t.today}</button><button aria-pressed={!todayOnly} onClick={() => setTodayOnly(false)}>{REPORT_WORDS[lang].all}</button>
      </div>
    </div>
    {error && <p role="alert" className="ai-error">{t.loadedError}</p>}{!loaded && <p role="status">{t.starting}</p>}
    {loaded && !shown.length && <section className="ai-empty"><span className="ai-heart" aria-hidden="true">♡</span><p>{REPORT_WORDS[lang].empty}</p></section>}
    <div className="ai-timeline">{[...grouped].map(([date, entries]) => <section key={date} className="ai-timeline-day">
      <h3>{date === today ? t.today : new Date(entries[0].created_at).toLocaleDateString(lang === 'th' ? 'th-TH' : 'en-GB', { timeZone: PATIENT_TZ, dateStyle: 'long' })}</h3>
      <div className="ai-timeline-rows">{entries.map(report => <ConversationHistoryItem key={report.id} report={report} lang={lang} onOpen={() => openConversation(report.id)}/>)}</div>
    </section>)}</div>
  </div>;
}
