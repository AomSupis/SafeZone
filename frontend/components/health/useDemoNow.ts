'use client';
// "Now" on the demo clock, for hosts without the caregiver context (the patient app).
// Same sync and tick as useSafeZone in lib/caregiver/data.ts, without the rest of the snapshot.
import { apiFetchOptional, isAbort, paths } from '../../lib/api';
import { clockNow, clockSpeed, syncClock, type ClockInfo } from '../../lib/caregiver/clock';
import { useEffect, useState } from 'react';

/** How often to re-read GET /demo/clock (real ms). */
const CLOCK_SYNC_MS = 10_000;

export function useDemoNow(): number {
  const [now, setNow] = useState(() => clockNow());

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    async function sync() {
      try {
        const sentAt = Date.now();
        const info = await apiFetchOptional<ClockInfo>(paths.demoClock(), { signal: controller.signal });
        if (active) syncClock(info, (sentAt + Date.now()) / 2);
      } catch (e) {
        if (isAbort(e) || !active) return;
        // Keep the last anchor; the next sync tries again.
      }
      if (active) timer = setTimeout(sync, CLOCK_SYNC_MS);
    }
    void sync();
    // Tick faster when the demo clock is sped up, so elapsed times keep moving.
    const clock = setInterval(() => setNow((previous) => { const t = clockNow(); return clockSpeed() > 1 || t - previous >= 1000 ? t : previous; }), 250);
    return () => { active = false; clearTimeout(timer); controller.abort(); clearInterval(clock); };
  }, []);

  return now;
}
