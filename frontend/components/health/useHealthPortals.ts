'use client';
// Demo connection portals for the shared Health cards: read the states once, then toggle one on tap.
// Used by the caregiver Health screen and the patient "My health" screen. Writes 404 outside demo mode,
// which shows a calm "Available in the demo" note instead of an error.
import { PATIENT_ID } from '../../lib/caregiver/config';
import { ApiError, apiFetch, apiFetchOptional, isAbort, paths, type HealthPortal, type HealthPortalId, type HealthPortals } from '../../lib/api';
import { portalAction, portalList, portalNote, type PortalNote } from '../../lib/health';
import { useCallback, useEffect, useRef, useState } from 'react';

export function useHealthPortals() {
  const [portals, setPortals] = useState<HealthPortal[] | null>(null);
  const [busy, setBusy] = useState<HealthPortalId | null>(null);
  const [note, setNote] = useState<PortalNote | null>(null);
  const current = useRef<HealthPortal[] | null>(null);
  current.current = portals;

  useEffect(() => {
    const controller = new AbortController();
    apiFetchOptional<HealthPortals>(paths.healthPortals(PATIENT_ID), { signal: controller.signal })
      .then((view) => { if (view) setPortals(view.portals); })
      .catch(() => { /* rows keep the not-connected defaults */ });
    return () => controller.abort();
  }, []);

  const toggle = useCallback(async (id: HealthPortalId) => {
    const action = portalAction(portalList(current.current).find((p) => p.id === id));
    if (!action) return;
    setBusy(id);
    setNote(null);
    try {
      const view = await apiFetch<HealthPortals>(paths.healthPortal(PATIENT_ID, id, action), { method: 'POST' });
      setPortals(view.portals);
    } catch (e) {
      if (!isAbort(e)) setNote(portalNote(e instanceof ApiError ? e.status : 0));
    } finally {
      setBusy(null);
    }
  }, []);

  return { portals, busy, note, toggle };
}
