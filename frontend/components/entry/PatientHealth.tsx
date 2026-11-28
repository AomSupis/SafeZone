'use client';
// Patient host for the shared Health cards. Same data hooks as the caregiver screen; "now" comes
// from the demo clock directly because the patient app has no caregiver context.
import { useEntryLanguage } from '../../lib/entry-i18n';
import { DICTS } from '../../lib/caregiver/i18n';
import { ageSeconds, isStale } from '../../lib/caregiver/data';
import { HEALTH_DICTS, healthIntro, liveIsStale } from '../../lib/health';
import BrandLogo from '../brand/BrandLogo';
import HealthCards from '../health/HealthCards';
import { useDemoNow } from '../health/useDemoNow';
import { useHealth } from '../health/useHealth';
import { useHealthPortals } from '../health/useHealthPortals';

export default function PatientHealth() {
  const { lang } = useEntryLanguage();
  const h = HEALTH_DICTS[lang];
  const t = DICTS[lang];
  const now = useDemoNow();
  const { sample, live, ticks, failed, liveDown } = useHealth();
  const { portals, busy, note, toggle } = useHealthPortals();
  const stale = liveIsStale(live, now, (timestamp, at) => isStale({ timestamp } as Parameters<typeof isStale>[0], at));
  const signalLine = (live?.last_reading_at && stale)
    ? t.updatedStale(t.ago(ageSeconds(live.last_reading_at, now)))
    : h.live;

  return <div className="ci-feed hz-patient" lang={lang}>
    <div className="ci-top"><BrandLogo size="small"/></div>
    <h1>{h.patientOpen}</h1>
    <HealthCards
      lang={lang}
      copy={h}
      intro={healthIntro(h, lang, portals, 'patient')}
      sample={sample}
      live={live}
      ticks={ticks}
      failed={failed}
      liveDown={liveDown}
      stale={stale}
      signalLine={signalLine}
      portals={portals}
      onTogglePortal={toggle}
      portalBusy={busy}
      portalNote={note}
    />
  </div>;
}
