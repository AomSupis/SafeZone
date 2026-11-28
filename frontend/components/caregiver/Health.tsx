'use client';
// Caregiver host for the shared Health cards. Data fetching and navigation stay here;
// the cards themselves (components/health/HealthCards.tsx) take only props.
import { BackBar } from './ui';
import { useApp } from './context';
import { PATIENT_ID } from '../../lib/caregiver/config';
import { ageSeconds, isStale } from '../../lib/caregiver/data';
import { apiFetch, apiFetchOptional, isAbort, paths, type HealthLive, type HealthSample } from '../../lib/api';
import { HEALTH_DICTS, HEALTH_POLL_MS, liveIsStale, pushTick, type HrTick } from '../../lib/health';
import HealthCards from '../health/HealthCards';
import { useEffect, useState } from 'react';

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

export default function Health() {
  const { lang, now, t } = useApp();
  const h = HEALTH_DICTS[lang];
  const { sample, live, ticks, failed, liveDown } = useHealth();
  const stale = liveIsStale(live, now, (timestamp, at) => isStale({ timestamp } as Parameters<typeof isStale>[0], at));
  const signalLine = (live?.last_reading_at && stale)
    ? t.updatedStale(t.ago(ageSeconds(live.last_reading_at, now)))
    : h.live;
  const garmin = sample?.provider?.garmin ?? live?.provider?.garmin;

  return <div className="cg-page hz-page">
    <BackBar title={<h1 className="cg-h2 cg-inline">{h.title}</h1>} label={h.back} />
    <HealthCards
      lang={lang}
      copy={h}
      intro={h.intro}
      sample={sample}
      live={live}
      ticks={ticks}
      failed={failed}
      liveDown={liveDown}
      stale={stale}
      signalLine={signalLine}
      garmin={garmin}
    />
  </div>;
}
