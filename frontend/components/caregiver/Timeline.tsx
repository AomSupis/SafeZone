'use client';
// Timeline tab: what happened, day by day in her timezone. Places, alerts, outing check-ins and the conversations
// she chose to share (a summary line only; the transcript is one tap away, and only when she shared it).
// Open act-now rows can open the alert screen; the bell stays the place to act. Everything else is read-only.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from './context';
import { apiFetch, apiFetchOptional, paths } from '../../lib/api';
import { PATIENT_ID, PATIENT_TZ } from '../../lib/caregiver/config';
import { localise } from '../../lib/caregiver/patient';
import { OVERVIEW_CARD_WORDS, overviewCardCopy, overviewDay, topicsTitle, type Overview } from '../../lib/care-overview';
import { companionCall, type CareReport, type Message } from '../../lib/companion';
import {
  TIMELINE_FILTERS, TIMELINE_WORDS, appendDays, chatExpand, chatRead, chatSummary, dayLabel, detourRows, filterDays, localDay, mergeDetours, openAlertKey, rowCopy, rowTone, timeLabel,
  type TimelineDay, type TimelineFilter, type TimelineItem, type TimelineResponse, type TimelineState, type TLang,
} from '../../lib/timeline';
import { routeSteps } from '../../lib/caregiver/data';
import ConversationThread from '../companion/ConversationThread';
import AIReportSummary from '../companion/AIReportSummary';

const REFRESH_MS = 15000;
const STATE_CHIP: Record<TimelineState, string> = { open: 'cg-chip-red', handled: 'cg-chip-grey', found: 'cg-chip-green' };

export default function Timeline() {
  const { lang, alerts, go, now, data } = useApp();
  const w = TIMELINE_WORDS[lang];
  const [chip, setChip] = useState<TimelineFilter>('all');
  const [days, setDays] = useState<TimelineDay[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadingMore, setLoadingMore] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  // Reports marked read here, so the row says Read before the next refresh brings reviewed=true.
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(() => new Set());
  const paged = useRef(false);
  const version = useRef(0);

  const load = useCallback(async (filter: TimelineFilter, quiet = false) => {
    const v = ++version.current;
    if (!quiet) setStatus('loading');
    try {
      // 404 means nothing has been recorded for her yet: an empty timeline.
      const body = await apiFetchOptional<TimelineResponse>(paths.timeline(PATIENT_ID, { filter, tz: PATIENT_TZ }));
      if (v !== version.current) return;
      setDays(body?.days ?? []); setNext(body?.next_before ?? null); paged.current = false; setStatus('ready');
    } catch {
      if (v === version.current && !quiet) setStatus('error');
    }
  }, []);

  useEffect(() => {
    void load(chip);
    // Keep the first page fresh while it is the only one shown; earlier pages the caregiver opened stay put.
    const timer = setInterval(() => { if (!paged.current) void load(chip, true); }, REFRESH_MS);
    return () => { version.current++; clearInterval(timer); };
  }, [chip, load]);

  async function loadEarlier() {
    if (!next || loadingMore) return;
    const v = version.current;
    setLoadingMore(true);
    try {
      const body = await apiFetchOptional<TimelineResponse>(paths.timeline(PATIENT_ID, { filter: chip, tz: PATIENT_TZ, before: next }));
      if (v !== version.current) return;
      paged.current = true;
      setDays((shown) => appendDays(shown, body?.days ?? [])); setNext(body?.next_before ?? null);
    } catch {
      // Leave the page as it is; the button stays so the caregiver can try again.
    } finally {
      setLoadingMore(false);
    }
  }

  const markRead = useCallback(async (reportId: string) => {
    await apiFetch(paths.companionReview(PATIENT_ID, reportId), { method: 'POST' });
    setReadIds((ids) => new Set(ids).add(reportId));
  }, []);

  const today = localDay(now, PATIENT_TZ);
  // Route detours are derived from her live history (the backend has no usual route), as Alerts-type rows.
  const detours = useMemo(() => detourRows(routeSteps(data.history).map((s) => ({ at: s.location.timestamp, active: s.reading.active, distanceM: s.reading.distanceM })), PATIENT_TZ), [data.history]);
  const shown = filterDays(chip === 'chats' ? days : mergeDetours(days, detours, next !== null), chip);
  const bellKeys = alerts.map((a) => a.key);

  return <div className="cg-page cg-tl-page">
    <div className="cg-bar"><span className="cg-bar-title"><h1 className="cg-h2 cg-inline">{w.title}</h1></span></div>
    <p className="cg-muted">{w.intro}</p>
    <div className="cg-seg cg-tl-chips" role="group" aria-label={w.chipsLabel}>
      {TIMELINE_FILTERS.map((f) => <button key={f} type="button" aria-pressed={chip === f} onClick={() => { setChip(f); setExpanded(null); }}>{w.chips[f]}</button>)}
    </div>
    {status === 'ready' && chip !== 'alerts' && <OverviewCard day={overviewDay(days, today)} today={today} lang={lang} />}
    {status === 'loading' && <p className="cg-p cg-muted" role="status">{w.loading}</p>}
    {status === 'error' && <p className="cg-p" role="alert">{w.failed} <button type="button" className="cg-link" onClick={() => void load(chip)}>{w.retry}</button></p>}
    {status === 'ready' && shown.length === 0 && <p className="cg-p cg-empty cg-muted">{w.empty[chip]}</p>}
    {status !== 'loading' && shown.map((day) => <section key={day.date} className="cg-tl-day">
      <h2 className="cg-h3 cg-tl-day-head">{dayLabel(day.date, today, lang)}</h2>
      <ol className="cg-timeline">
        {day.items.map((item) => <Row key={item.id} item={item} lang={lang} alertKey={openAlertKey(item, bellKeys)}
          expanded={expanded === item.id} onToggle={() => setExpanded((id) => (id === item.id ? null : item.id))}
          onOpenAlert={(key) => go({ name: 'alert', key })}
          read={chatRead(item, readIds)} onRead={() => markRead(item.payload.report_id ?? '')} />)}
      </ol>
    </section>)}
    {status === 'ready' && next && <button type="button" className="cg-btn cg-btn-outline cg-tl-more" disabled={loadingMore} onClick={() => void loadEarlier()}>{loadingMore ? w.loadingMore : w.more}</button>}
  </div>;
}

function Row({ item, lang, alertKey, expanded, onToggle, onOpenAlert, read, onRead }: {
  item: TimelineItem; lang: TLang; alertKey: string | null; expanded: boolean; onToggle: () => void; onOpenAlert: (key: string) => void;
  read: boolean; onRead: () => Promise<void>;
}) {
  const w = TIMELINE_WORDS[lang];
  const chat = item.kind === 'chat';
  // Chat rows: the summary line only, from the shared topics, in the UI language.
  const copy = chat ? { title: topicsTitle(item.payload.topics ?? [], lang), detail: chatSummary(item, lang) } : rowCopy(item, lang, (s) => localise(s, lang));
  return <li className={chat ? 'cg-tl-chat' : undefined}>
    <time dateTime={item.at}>{timeLabel(item.at, lang, PATIENT_TZ)}</time>
    <span className={`cg-tl-dot cg-tl-${rowTone(item)}`} />
    <span className="cg-tl-body">
      {chat
        ? <button type="button" className="cg-tl-toggle" aria-expanded={expanded} onClick={onToggle}>
            <strong>{copy.title}</strong><span className="cg-muted">{copy.detail}</span>
            <span className="cg-link">{expanded ? w.hide : chatExpand(item) === 'transcript' ? w.showChat : w.showSummary}</span>
          </button>
        : <><strong>{copy.title}</strong>{copy.detail && <span className="cg-muted">{copy.detail}</span>}</>}
      {item.state && <span className={`cg-chip cg-tl-state ${STATE_CHIP[item.state]}`}>{w.state[item.state]}</span>}
      {alertKey && <button type="button" className="cg-link" onClick={() => onOpenAlert(alertKey)}>{w.openAlert}</button>}
      {chat && expanded && <ChatDetail item={item} lang={lang} />}
      {chat && expanded && <ReadControl read={read} lang={lang} onRead={onRead} />}
    </span>
  </li>;
}

/** A quiet "Mark as read" under an expanded shared chat (POST .../companion/reports/{id}/review), then just "Read". */
function ReadControl({ read, lang, onRead }: { read: boolean; lang: TLang; onRead: () => Promise<void> }) {
  const w = TIMELINE_WORDS[lang];
  const [state, setState] = useState<'idle' | 'saving' | 'error'>('idle');
  if (read) return <p className="cg-p cg-muted cg-tl-read">{w.read}</p>;
  async function mark() {
    setState('saving');
    try { await onRead(); setState('idle'); } catch { setState('error'); }
  }
  return <p className="cg-p cg-tl-read">
    <button type="button" className="cg-link" disabled={state === 'saving'} onClick={() => void mark()}>{w.markRead}</button>
    {state === 'error' && <span className="cg-muted" role="alert"> {w.readFailed}</span>}
  </p>;
}

/** The expanded chat: her shared transcript, or the summary-only note when she kept the conversation private. */
function ChatDetail({ item, lang }: { item: TimelineItem; lang: TLang }) {
  const reportId = item.payload.report_id;
  const [report, setReport] = useState<CareReport | null>(null);
  useEffect(() => {
    let active = true;
    setReport(null);
    if (reportId) void companionCall<CareReport>(`/reports/${encodeURIComponent(reportId)}`)
      .then(result => { if (active) setReport(result); }).catch(() => undefined);
    return () => { active = false; };
  }, [reportId]);
  return <div className="cg-tl-detail">
    {report && <AIReportSummary report={report} lang={lang}/>}
    <ChatTranscript item={item} lang={lang}/>
  </div>;
}

function ChatTranscript({ item, lang }: { item: TimelineItem; lang: TLang }) {
  const w = TIMELINE_WORDS[lang];
  const reportId = item.payload.report_id ?? '';
  const shared = chatExpand(item) === 'transcript';
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [state, setState] = useState<'loading' | 'private' | 'error'>(shared ? 'loading' : 'private');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!shared) { setState('private'); return; }
    let active = true;
    setState('loading');
    companionCall<{ messages: Message[] }>(`/reports/${encodeURIComponent(reportId)}/conversation`)
      .then((data) => { if (active) setMessages(data.messages); })
      // 403: the transcript is not shared (any more), which is the same as summary-only.
      .catch((e: unknown) => { if (active) setState(e instanceof Error && e.message === 'conversation_not_shared' ? 'private' : 'error'); });
    return () => { active = false; };
  }, [reportId, shared, retry]);
  if (shared && messages) return <div className="cg-tl-detail"><ConversationThread messages={messages} name={item.payload.name ?? ''} lang={lang} /></div>;
  if (state === 'private') return <p className="cg-p cg-tl-detail cg-tl-private">{w.summaryOnly}</p>;
  if (state === 'error') return <p className="cg-p cg-tl-detail" role="alert">{w.chatFailed} <button type="button" className="cg-link" onClick={() => setRetry((n) => n + 1)}>{w.retry}</button></p>;
  return <p className="cg-p cg-tl-detail cg-muted" role="status">{w.chatLoading}</p>;
}


/** The daily overview of shared conversations (GET .../companion/reports/overview) as one compact card. Counts and topics only. */
function OverviewCard({ day, today, lang }: { day: string; today: string; lang: TLang }) {
  const w = OVERVIEW_CARD_WORDS[lang];
  const [state, setState] = useState<{ day: string; overview: Overview | null; failed: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    apiFetch<Overview>(paths.companion(PATIENT_ID, `/reports/overview?day=${day}&tz=${encodeURIComponent(PATIENT_TZ)}`))
      .then((overview) => { if (live) setState({ day, overview, failed: false }); })
      .catch(() => { if (live) setState({ day, overview: null, failed: true }); });
    return () => { live = false; };
  }, [day]);
  const ready = state?.day === day ? state : null;
  const copy = ready?.overview ? overviewCardCopy(ready.overview, lang) : null;
  return <section className="cg-card cg-tl-overview" aria-label={w.title}>
    <h2 className="cg-h3">{w.title} · <span className="cg-muted">{dayLabel(day, today, lang)}</span></h2>
    {!ready && <p className="cg-muted" role="status">{w.loading}</p>}
    {ready?.failed && <p className="cg-muted" role="alert">{w.failed}</p>}
    {copy && <>
      <p><strong>{copy.basis}</strong>{copy.unreviewed && <span className="cg-muted"> · {copy.unreviewed}</span>}</p>
      {copy.topics && <p className="cg-muted">{w.topics}: {copy.topics}</p>}
      <p className="cg-muted cg-tl-scope">{w.scope}</p>
    </>}
  </section>;
}
