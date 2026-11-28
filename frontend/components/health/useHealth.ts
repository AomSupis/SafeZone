'use client';
// Health data for the shared cards: the 7-day sample once, then the live heart-rate tick on a poll.
// Used by the caregiver Health screen and the patient "My health" screen.
import { PATIENT_ID } from '../../lib/caregiver/config';
import { apiFetch, apiFetchOptional, isAbort, paths, type HealthLive, type HealthSample } from '../../lib/api';
import { HEALTH_POLL_MS, pushTick, type HrTick } from '../../lib/health';
import { useEffect, useState } from 'react';

export function useHealth() {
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
