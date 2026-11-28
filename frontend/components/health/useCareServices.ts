'use client';
// Care services (backend/care_services.py): read the list once; "Preview" asks the stub, which books nothing.
import { PATIENT_ID } from '../../lib/caregiver/config';
import { apiFetch, apiFetchOptional, isAbort, paths } from '../../lib/api';
import type { CareServiceId, CareServicesView } from '../../lib/care-services';
import { useCallback, useEffect, useState } from 'react';

export function useCareServices() {
  const [view, setView] = useState<CareServicesView | null>(null);
  const [note, setNote] = useState<{ id: CareServiceId; ok: boolean } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    apiFetchOptional<CareServicesView>(paths.careServices(PATIENT_ID), { signal: controller.signal })
      .then((v) => { if (v) setView(v); })
      .catch(() => { /* the defaults are shown */ });
    return () => controller.abort();
  }, []);

  const preview = useCallback(async (id: CareServiceId) => {
    try {
      await apiFetch(paths.careServiceRequest(PATIENT_ID, id), { method: 'POST' });
      setNote({ id, ok: true });
    } catch (e) {
      if (!isAbort(e)) setNote({ id, ok: false });
    }
  }, []);

  return { view, note, preview };
}
