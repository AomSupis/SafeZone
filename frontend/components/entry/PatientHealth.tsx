'use client';
// Patient host for the shared Health cards. Same data hook as the caregiver screen; "now" comes
// from the demo clock directly because the patient app has no caregiver context.
import { useEntryLanguage } from '../../lib/entry-i18n';
import { DICTS } from '../../lib/caregiver/i18n';
import { ageSeconds, isStale } from '../../lib/caregiver/data';
import { HEALTH_DICTS, liveIsStale } from '../../lib/health';
import LanguageSwitch from './LanguageSwitch';
import BrandLogo from '../brand/BrandLogo';
import HealthCards from '../health/HealthCards';
import { useDemoNow } from '../health/useDemoNow';
import { useHealth } from '../health/useHealth';

export default function PatientHealth({ onBack }: { onBack: () => void }) {
  const { lang, setLang } = useEntryLanguage();
  const h = HEALTH_DICTS[lang];
  const t = DICTS[lang];
  const now = useDemoNow();
  const { sample, live, ticks, failed, liveDown } = useHealth();
  const stale = liveIsStale(live, now, (timestamp, at) => isStale({ timestamp } as Parameters<typeof isStale>[0], at));
  const signalLine = (live?.last_reading_at && stale)
    ? t.updatedStale(t.ago(ageSeconds(live.last_reading_at, now)))
    : h.live;
  const garmin = sample?.provider?.garmin ?? live?.provider?.garmin;

  return <div className="ci-feed hz-patient" lang={lang}>
    <div className="ci-top"><button type="button" className="ci-back" onClick={onBack}>← {h.patientBack}</button><BrandLogo size="small"/><LanguageSwitch lang={lang} onChange={setLang}/></div>
    <h1>{h.patientOpen}</h1>
    <HealthCards
      lang={lang}
      copy={h}
      intro={h.patientIntro}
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
