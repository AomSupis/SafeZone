'use client';
// Props-driven Health cards. No caregiver context, no API calls: the host screen passes data and callbacks.
import { Heart, Moon, Steps, Warn, Watch } from './icons';
import { HEALTH_DICTS, activityLabel, deviceButtons, familyAlertLine, formatSteps, hrWarning, sleepParts, trendPoints, weekBars, weekday, type HealthDict, type HealthLang, type HrTick } from '../../lib/health';
import type { HealthDay, HealthLive, HealthProviderView, HealthSample } from '../../lib/api';
import './health.css';

const TREND_W = 220;
const TREND_H = 48;

export type HealthCardsProps = {
  lang: HealthLang;
  copy?: HealthDict;
  intro?: string;
  sample: HealthSample | null;
  live: HealthLive | null;
  ticks: HrTick[];
  failed: boolean;
  liveDown: boolean;
  stale: boolean;
  signalLine: string;
  garmin?: HealthProviderView['garmin'] | null;
  onConnectGarmin?: () => void;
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
  lang, copy, intro, sample, live, ticks, failed, liveDown, stale, signalLine, garmin, onConnectGarmin,
}: HealthCardsProps) {
  const h = copy ?? HEALTH_DICTS[lang];
  const days = sample?.days ?? [];
  const today = days[days.length - 1];
  const sleep = today ? sleepParts(today.sleep_h) : null;
  const hr = liveDown ? undefined : live?.heart_rate;
  const warn = hrWarning(live, stale);
  const resting = hr?.resting_bpm ?? today?.resting_hr ?? null;
  const family = !stale ? familyAlertLine(h, live) : null;
  const tag = { badge: h.sampleBadge, label: sample?.label ?? h.sampleLabel };
  const buttons = deviceButtons(h, garmin);

  return <>
    {intro && <p className="cg-p">{intro}</p>}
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
      <SampleTag {...tag} />
    </section>

    <section className="cg-card hz-card" aria-labelledby="hz-steps">
      <h2 id="hz-steps" className="hz-card-title"><span className="hz-ico"><Steps size={20} /></span>{h.stepsTitle}</h2>
      {today ? <>
        <p className="hz-big"><span className="cg-small cg-muted">{h.stepsToday}</span> <strong>{formatSteps(today.steps, lang)}</strong></p>
        <p className="cg-small cg-muted">{h.week}</p>
        <WeekBars days={days} metric="steps" title={h.stepsTitle} lang={lang} h={h} />
      </> : !failed && <p className="cg-muted">{h.loading}</p>}
      <SampleTag {...tag} />
    </section>

    <section className="cg-card hz-card" aria-labelledby="hz-sleep">
      <h2 id="hz-sleep" className="hz-card-title"><span className="hz-ico"><Moon size={20} /></span>{h.sleepTitle}</h2>
      {today && sleep ? <>
        <p className="hz-big"><span className="cg-small cg-muted">{h.sleepLast}</span> <strong>{h.sleepValue(sleep.h, sleep.m)}</strong></p>
        <p className="cg-small cg-muted">{h.week}</p>
        <WeekBars days={days} metric="sleep_h" title={h.sleepTitle} lang={lang} h={h} />
      </> : !failed && <p className="cg-muted">{h.loading}</p>}
      <SampleTag {...tag} />
    </section>

    <section className="cg-group" aria-labelledby="hz-connect">
      <h2 id="hz-connect">{h.connectTitle}</h2>
      <div className="hz-connect">
        {buttons.map((c) => {
          const clickable = c.kind === 'live' && c.id === 'garmin' && onConnectGarmin;
          return <button key={c.id} type="button"
            className={`cg-btn cg-btn-outline cg-btn-left${c.kind === 'live' ? '' : ' hz-roadmap'}`}
            disabled={!clickable}
            aria-disabled={!clickable ? 'true' : undefined}
            title={c.note}
            onClick={clickable ? onConnectGarmin : undefined}>
            <Watch size={20} />
            <span className="cg-btn-stack"><span>{c.label}</span><small>{c.note}</small></span>
            <span className="hz-roadmap-badge">{c.badge}</span>
          </button>;
        })}
      </div>
    </section>
    <p className="cg-tiny">{h.thresholdsNote}</p>
  </>;
}
