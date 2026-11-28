'use client';
// Props-driven Health cards. No caregiver context, no API calls: the host screen passes data and callbacks.
// Order: live heart rate first, then the 7-day sample (steps, sleep) under one heading, then one compact
// connect group whose rows toggle the demo portals through `onTogglePortal`.
import { Heart, Moon, Steps, Warn, Watch } from './icons';
import { HEALTH_DICTS, activityLabel, familyAlertLine, formatSteps, hrWarning, portalNoteText, portalRows, shownAsLine, sleepParts, trendPoints, weekBars, weekday, type HealthDict, type HealthLang, type HrTick, type PortalNote } from '../../lib/health';
import type { HealthDay, HealthLive, HealthPortal, HealthPortalId, HealthSample } from '../../lib/api';
import './health.css';
import './portals.css';

const TREND_W = 220;
const TREND_H = 48;

export type HealthCardsProps = {
  lang: HealthLang;
  copy?: HealthDict;
  intro?: string;
  audience?: string;
  sample: HealthSample | null;
  live: HealthLive | null;
  ticks: HrTick[];
  failed: boolean;
  liveDown: boolean;
  stale: boolean;
  signalLine: string;
  /** Demo connection portals; null until the host has loaded them (rows then show Not connected). */
  portals: HealthPortal[] | null;
  onTogglePortal: (id: HealthPortalId) => void;
  portalBusy?: HealthPortalId | null;
  portalNote?: PortalNote | null;
};

function SampleTag({ label, badge }: { label: string; badge: string }) {
  return <p className="hz-sample"><span className="hz-sample-badge">{badge}</span>{label}</p>;
}

function WeekBars({ days, metric, title, lang, h }: { days: HealthDay[]; metric: 'steps' | 'sleep_h'; title: string; lang: HealthLang; h: HealthDict }) {
  const bars = weekBars(days, metric);
  return <figure className="hz-bars" aria-label={h.barsLabel(title)}>
    {days.map((d, i) => <span key={d.date} className="hz-bar-col">
      <span className="hz-bar" style={{ height: `${Math.max(4, bars[i])}%` }} />
      <small>{weekday(d.date, lang)}</small>
    </span>)}
  </figure>;
}

export default function HealthCards({
  lang, copy, intro, audience, sample, live, ticks, failed, liveDown, stale, signalLine, portals, onTogglePortal, portalBusy, portalNote,
}: HealthCardsProps) {
  const h = copy ?? HEALTH_DICTS[lang];
  const days = sample?.days ?? [];
  const today = days[days.length - 1];
  const sleep = today ? sleepParts(today.sleep_h) : null;
  const hr = liveDown ? undefined : live?.heart_rate;
  const warn = hrWarning(live, stale);
  const resting = hr?.resting_bpm ?? today?.resting_hr ?? null;
  const family = !stale ? familyAlertLine(h, live) : null;
  const shownAs = shownAsLine(h, lang, portals);
  const sampleTag = { badge: h.sampleBadge, label: shownAs ? `${h.sampleLabel} · ${shownAs}` : h.sampleLabel };
  const weekTag = sample?.sample === false
    ? { badge: h.exportBadge, label: sample.label }
    : { badge: h.sampleBadge, label: shownAs ? `${sample?.label ?? h.sampleLabel} · ${shownAs}` : (sample?.label ?? h.sampleLabel) };
  const rows = portalRows(h, portals);
  const note = portalNoteText(h, portalNote);

  return <>
    {intro && <p className="cg-p hz-intro">{intro}</p>}
    {audience && <p className="cg-small cg-muted hz-audience">{audience}</p>}
    {failed && <p role="alert" className="cg-error">{h.failed}</p>}

    <section className={`cg-card hz-card${warn ? ' hz-card-warn' : ''}`} aria-labelledby="hz-hr">
      <div className="cg-spread">
        <h2 id="hz-hr" className="hz-card-title"><span className="hz-ico"><Heart size={20} /></span>{h.hrTitle}</h2>
        {live && !liveDown && <span className="cg-chip cg-chip-grey">{activityLabel(h, live.activity, live.moving)}</span>}
      </div>
      {hr ? <p className={`hz-big${stale ? ' hz-stale' : ''}`} aria-live="polite"><strong>{hr.bpm}</strong> <span>{h.bpm}</span></p>
        : <p className="cg-muted">{liveDown ? h.hrUnavailable : h.loading}</p>}
      {ticks.length > 1 && !liveDown && <svg className="hz-trend" viewBox={`0 0 ${TREND_W} ${TREND_H}`} role="img" aria-label={h.trendLabel} preserveAspectRatio="none">
        <polyline points={trendPoints(ticks, TREND_W, TREND_H)} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>}
      {resting !== null && <p className="cg-small cg-muted">{h.restingLine(resting)}</p>}
      {hr && <p className="cg-small cg-muted">{stale ? signalLine : `${h.thresholdLine(hr.threshold_bpm)} · ${h.live}`}</p>}
      {warn && hr && <div className="hz-warn" role="alert">
        <Warn size={20} />
        <span><strong>{h.hrWarnTitle(hr.threshold_bpm)}</strong><span>{h.hrWarnBody}</span>{family && <span>{family}</span>}</span>
      </div>}
      <SampleTag {...sampleTag} />
    </section>

    <section className="hz-week" aria-labelledby="hz-week">
      <h2 id="hz-week" className="hz-section-title">{h.week}</h2>
      <div className="cg-card hz-card">
        <h3 id="hz-steps" className="hz-card-title"><span className="hz-ico"><Steps size={20} /></span>{h.stepsTitle}</h3>
        {today ? <>
          <p className="hz-big"><span className="cg-small cg-muted">{h.stepsToday}</span> <strong>{formatSteps(today.steps, lang)}</strong></p>
          <WeekBars days={days} metric="steps" title={h.stepsTitle} lang={lang} h={h} />
        </> : !failed && <p className="cg-muted">{h.loading}</p>}
      </div>
      <div className="cg-card hz-card">
        <h3 id="hz-sleep" className="hz-card-title"><span className="hz-ico"><Moon size={20} /></span>{h.sleepTitle}</h3>
        {today && sleep ? <>
          <p className="hz-big"><span className="cg-small cg-muted">{h.sleepLast}</span> <strong>{h.sleepValue(sleep.h, sleep.m)}</strong></p>
          <WeekBars days={days} metric="sleep_h" title={h.sleepTitle} lang={lang} h={h} />
        </> : !failed && <p className="cg-muted">{h.loading}</p>}
      </div>
      <SampleTag {...weekTag} />
    </section>

    <section className="cg-card hz-card hz-portals" aria-labelledby="hz-connect">
      <h2 id="hz-connect" className="hz-card-title"><span className="hz-ico"><Watch size={20} /></span>{h.connectTitle}</h2>
      <ul className="hz-portal-list">
        {rows.map((r) => <li key={r.id} className="hz-portal-row">
          <span className="hz-portal-text">
            <strong>{r.name}</strong>
            <small className={r.connected ? 'hz-portal-on' : undefined}>{r.status}</small>
          </span>
          {r.action && <button type="button" className="cg-btn hz-portal-btn" data-action={r.action}
            aria-label={r.ariaLabel ?? undefined}
            aria-busy={portalBusy === r.id ? 'true' : undefined}
            disabled={portalBusy === r.id}
            onClick={() => onTogglePortal(r.id)}>{r.actionLabel}</button>}
        </li>)}
      </ul>
      {note && <p className="hz-portal-note" role="status">{note}</p>}
      <p className="cg-small cg-muted">{h.portalsNote}</p>
    </section>

    <section className="cg-card hz-card hz-fall" aria-labelledby="hz-fall">
      <h2 id="hz-fall" className="hz-card-title"><span className="hz-ico"><Warn size={20} /></span>{h.fallTitle}</h2>
      <p className="hz-sample"><span className="hz-sample-badge">{h.fallBadge}</span></p>
      <p className="cg-small cg-muted">{h.fallBody}</p>
    </section>
    <p className="cg-tiny">{h.thresholdsNote}</p>
  </>;
}
