'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { PATIENT_ID } from '../../lib/caregiver/config';
import type { LogEntry } from '../../lib/demo/line-chat';

/** Every LINE message SafeZone sent or received in the demo, polled from the API. clear() after a demo reset. */
export function useLineLog(enabled: boolean) {
  const [log, setLog] = useState<LogEntry[]>([]);
  const [loaded, setLoaded] = useState(false);   // the first answer is in: what came before is not news
  const last = useRef(0);
  const generation = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    let active = true; let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const gen = generation.current;
      try {
        const fresh = await apiFetch<LogEntry[]>(`/demo/line/chat?patient_id=${PATIENT_ID}&after=${last.current}`);
        if (active && gen === generation.current && fresh.length) {
          last.current = fresh[fresh.length - 1].id;
          setLog((l) => [...l, ...fresh].slice(-300));
        }
        if (active) setLoaded(true);
      } catch { /* the console already says when the API is down */ }
      if (active) timer = setTimeout(poll, 1200);
    }
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [enabled]);

  /** Forget what was shown (the API's log was just cleared); ids keep counting up, so the next poll carries on. */
  const clear = useCallback(() => { generation.current++; setLog([]); }, []);
  return { log, loaded, clear };
}
