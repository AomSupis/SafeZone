'use client';
// Caregiver host for the shared Health cards. Data fetching and navigation stay here;
// the cards themselves (components/health/HealthCards.tsx) take only props.
import { useApp } from './context';
import { ageSeconds, isStale } from '../../lib/caregiver/data';
import { HEALTH_DICTS, healthIntro, liveIsStale } from '../../lib/health';
import HealthCards from '../health/HealthCards';
import { useHealth } from '../health/useHealth';
import { useHealthPortals } from '../health/useHealthPortals';
import CareServices from '../health/CareServices';
import { useCareServices } from '../health/useCareServices';

export default function Health() {
  const { lang, now, t } = useApp();
  const h = HEALTH_DICTS[lang];
  const { sample, live, ticks, failed, liveDown } = useHealth();
  const { portals, busy, note, toggle } = useHealthPortals();
  const care = useCareServices();
  const stale = liveIsStale(live, now, (timestamp, at) => isStale({ timestamp } as Parameters<typeof isStale>[0], at));
  const signalLine = (live?.last_reading_at && stale)
    ? t.updatedStale(t.ago(ageSeconds(live.last_reading_at, now)))
    : h.live;

  return <div className="cg-page hz-page">
    <div className="cg-bar"><span className="cg-bar-title"><h1 className="cg-h2 cg-inline">{h.title}</h1></span></div>
    <HealthCards
      lang={lang}
      copy={h}
      intro={healthIntro(h, lang, portals, 'caregiver')}
      audience={h.audience}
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
    <CareServices lang={lang} view={care.view} note={care.note} onPreview={(id) => void care.preview(id)} />
  </div>;
}
