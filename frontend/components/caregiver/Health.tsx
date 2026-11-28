'use client';
// Health tab (Notion SZ-TASK-49). Everything shown is SAMPLE data from the backend; no device is connected.
// A sustained sample spike is evaluated on the server (GPS ingest and incident routes), not only when this tab is open.
// The warning is hidden when the location is stale, and names who was alerted from the open incident.
import { useEffect, useState } from 'react';
import { BackBar } from './ui';
import { useApp } from './context';
import { Heart, Moon, Steps, Warn, Watch } from './Icons';
import { PATIENT_ID } from '../../lib/caregiver/config';
import { ageSeconds, isStale } from '../../lib/caregiver/data';
import { apiFetch, apiFetchOptional, isAbort, paths, type HealthDay, type HealthLive, type HealthSample } from '../../lib/api';
import { HEALTH_DICTS, HEALTH_POLL_MS, activityLabel, familyAlertLine, formatSteps, hrWarning, liveIsStale, pushTick, sleepParts, trendPoints, weekBars, weekday, type HealthDict, type HrTick } from '../../lib/caregiver/health';
import type { Lang } from '../../lib/caregiver/i18n';
import './health.css';

const TREND_W = 220;
const TREND_H = 48;

/** Weekly sample once, then a live heart-rate tick every few seconds (the value moves on the demo clock). */
function useHealth() {
  const [sample, setSample] = useState<HealthSample | null>(null);
  const [live, setLive] = useState<HealthLive | null>(null);
  const [ticks, setTicks] = useState<HrTick[]>([]);
  const [failed, setFailed] = useState(false);
  const [liveDown, setLiveDown] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    apiFetch<HealthSample>(paths.healthSample(PATIENT_ID), { signal: controller.signal })
      .then(setSample)
      .catch((e: unknown) => { if (!isAbort(e)) setFailed(true); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    async function tick() {
      try {
        const next = await apiFetchOptional<HealthLive>(paths.healthLive(PATIENT_ID), { signal: controller.signal });
        if (!active) return;
        setLive(next);
        setLiveDown(next === null);
        if (next) setTicks((t) => pushTick(t, { at: next.at, bpm: next.heart_rate.bpm }));
      } catch (e) {
        if (isAbort(e) || !active) return;
        setLive(null);
        setLiveDown(true);
      }
      if (active) timer = setTimeout(tick, HEALTH_POLL_MS);
    }
    void tick();
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, []);

  return { sample, live, ticks, failed, liveDown };
}

function SampleTag({ h }: { h: HealthDict }) {
  return <p className="hz-sample"><span className="hz-sample-badge">{h.sampleBadge}</span>{h.sampleLabel}</p>;
}

function WeekBars({ days, metric, title, lang, h }: { days: HealthDay[]; metric: 'steps' | 'sleep_h'; title: string; lang: Lang; h: HealthDict }) {
  const bars = weekBars(days, metric);
  return <figure className="hz-bars" aria-label={h.barsLabel(title)}>
    {days.map((d, i) => <span key={d.date} className="hz-bar-col">
      <span className="hz-bar" style={{ height: `${Math.max(4, bars[i])}%` }} />
      <small>{weekday(d.date, lang)}</small>
    </span>)}
  </figure>;
}

function HeartCard({ live, ticks, liveDown, restingFallback, h, stale, signalLine }: {
  live: HealthLive | null; ticks: HrTick[]; liveDown: boolean; restingFallback: number | null;
  h: HealthDict; stale: boolean; signalLine: string;
}) {
  const hr = liveDown ? undefined : live?.heart_rate;
  const warn = hrWarning(live, stale);
  const resting = hr?.resting_bpm ?? restingFallback;
  const family = !stale ? familyAlertLine(h, live) : null;
  return <section className={`cg-card hz-card${warn ? ' hz-card-warn' : ''}`} aria-labelledby="hz-hr">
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
    <SampleTag h={h} />
  </section>;
}

export default function Health() {
  const { lang, now, t } = useApp();
  const h = HEALTH_DICTS[lang];
  const { sample, live, ticks, failed, liveDown } = useHealth();
  const stale = liveIsStale(live, now, (timestamp, at) => isStale({ timestamp } as Parameters<typeof isStale>[0], at));
  const signalLine = (live?.last_reading_at && stale)
    ? t.updatedStale(t.ago(ageSeconds(live.last_reading_at, now)))
    : h.live;
  const days = sample?.days ?? [];
  const today = days[days.length - 1];
  const sleep = today ? sleepParts(today.sleep_h) : null;

  return <div className="cg-page hz-page">
    <BackBar title={<h1 className="cg-h2 cg-inline">{h.title}</h1>} label={h.back} />
    <p className="cg-p">{h.intro}</p>
    {failed && <p role="alert" className="cg-error">{h.failed}</p>}

    <HeartCard live={live} ticks={ticks} liveDown={liveDown} restingFallback={today?.resting_hr ?? null} h={h} stale={stale} signalLine={signalLine} />

    <section className="cg-card hz-card" aria-labelledby="hz-steps">
      <h2 id="hz-steps" className="hz-card-title"><span className="hz-ico"><Steps size={20} /></span>{h.stepsTitle}</h2>
      {today ? <>
        <p className="hz-big"><span className="cg-small cg-muted">{h.stepsToday}</span> <strong>{formatSteps(today.steps, lang)}</strong></p>
        <p className="cg-small cg-muted">{h.week}</p>
        <WeekBars days={days} metric="steps" title={h.stepsTitle} lang={lang} h={h} />
      </> : !failed && <p className="cg-muted">{h.loading}</p>}
      <SampleTag h={h} />
    </section>

    <section className="cg-card hz-card" aria-labelledby="hz-sleep">
      <h2 id="hz-sleep" className="hz-card-title"><span className="hz-ico"><Moon size={20} /></span>{h.sleepTitle}</h2>
      {today && sleep ? <>
        <p className="hz-big"><span className="cg-small cg-muted">{h.sleepLast}</span> <strong>{h.sleepValue(sleep.h, sleep.m)}</strong></p>
        <p className="cg-small cg-muted">{h.week}</p>
        <WeekBars days={days} metric="sleep_h" title={h.sleepTitle} lang={lang} h={h} />
      </> : !failed && <p className="cg-muted">{h.loading}</p>}
      <SampleTag h={h} />
    </section>

    <section className="cg-group" aria-labelledby="hz-connect">
      <h2 id="hz-connect">{h.connectTitle}</h2>
      <div className="hz-connect">
        {[{ id: 'whoop', label: h.connectWhoop, note: h.notYet }, { id: 'apple_watch', label: h.connectApple, note: h.appleNote }].map((c) =>
          <button key={c.id} type="button" className="cg-btn cg-btn-outline cg-btn-left hz-roadmap" disabled aria-disabled="true" title={h.notYet}>
            <Watch size={20} />
            <span className="cg-btn-stack"><span>{c.label}</span><small>{c.note}</small></span>
            <span className="hz-roadmap-badge">{h.roadmap}</span>
          </button>)}
      </div>
    </section>
    <p className="cg-tiny">{h.thresholdsNote}</p>
  </div>;
}
