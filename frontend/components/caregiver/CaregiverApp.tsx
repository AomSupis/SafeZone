'use client';
import { useCallback, useMemo, useState } from 'react';
import { DICTS } from '../../lib/caregiver/i18n';
import { useEntryLanguage } from '../../lib/entry-i18n';
import { activeAlerts, localiseData, useSafeZone } from '../../lib/caregiver/data';
import { bellAlerts } from '../../lib/caregiver/bell';
import { AppContext, type Screen, type Session } from './context';
import Home from './Home';
import History from './History';
import Timeline from './Timeline';
import { AlertScreen } from './Alerts';
import { CallScreen, ShareScreen } from './Help';
import { SettingsScreen, WhoScreen } from './Settings';
import ZoneEditor from './ZoneEditor';
import LabelPlace from './LabelPlace';
import Contacts from './Contacts';
import { OutingForm, OutingsScreen } from './Outings';
import CheckInFeed from '../checkins/CheckInFeed';
import CaregiverReports from '../companion/CaregiverReports';
import BrandLogo from '../brand/BrandLogo';
import Health from './Health';
import TabBar from '../nav/TabBar';
import { CAREGIVER_TAB_IDS, caregiverSelect, caregiverTab, type CaregiverTabId } from '../../lib/tabs';


export default function CaregiverApp({ session = null }: { session?: Session | null }) {
  const { data: raw, error, loaded, now, markFound, acknowledge, saveZones, savePlaces, saveContacts, saveOuting, outingEvent, askCompanion } = useSafeZone();
  const { lang, setLang } = useEntryLanguage();
  const [stack, setStack] = useState<Screen[]>([{ name: 'home' }]);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());

  const go = useCallback((s: Screen) => { setStack((st) => [...st, s]); window.scrollTo(0, 0); }, []);
  const selectTab = useCallback((tab: CaregiverTabId) => {
    setStack((st) => caregiverSelect(st, tab, (name) => ({ name }) as Screen) as Screen[]);
    window.scrollTo(0, 0);
  }, []);
  const back = useCallback(() => setStack((st) => (st.length > 1 ? st.slice(0, -1) : st)), []);
  const dismiss = useCallback((key: string) => setDismissed((d) => new Set(d).add(key)), []);
  const data = useMemo(() => localiseData(raw, lang), [raw, lang]);
  // Act-now only: the bell, the Home banner and the Home badge. Detours and old signals stay off it.
  const alerts = useMemo(() => bellAlerts(activeAlerts(data, now, dismissed)), [data, now, dismissed]);

  const ctx = { t: DICTS[lang], lang, setLang, data, error, loaded, now, alerts, dismiss, markFound, acknowledge, saveZones, savePlaces, saveContacts, saveOuting, outingEvent, askCompanion, session, go, back };
  const screen = stack[stack.length - 1];

  return <AppContext.Provider value={ctx}>
    <div className="cg-shell" lang={lang === 'th' ? 'th' : 'en-GB'}>
      <div className="cg-phone">
        {screen.name !== 'story' && screen.name !== 'care-reports' && <div className="cg-logo-header"><BrandLogo size="compact"/></div>}
        {screen.name === 'home' && <Home />}
        {screen.name === 'timeline' && <Timeline />}
        {screen.name === 'story' && <CheckInFeed/>}
        {screen.name === 'care-reports' && <CaregiverReports onBack={back}/>}
        {screen.name === 'history' && <History />}
        {screen.name === 'call' && <CallScreen at={screen.at} />}
        {screen.name === 'share' && <ShareScreen />}
        {screen.name === 'alert' && <AlertScreen alertKey={screen.key} />}
        {screen.name === 'settings' && <SettingsScreen />}
        {screen.name === 'who' && <WhoScreen />}
        {screen.name === 'zones' && <ZoneEditor />}
        {screen.name === 'place' && <LabelPlace />}
        {screen.name === 'contacts' && <Contacts />}
        {screen.name === 'outings' && <OutingsScreen />}
        {screen.name === 'outing' && <OutingForm key={screen.id ?? 'new'} id={screen.id} />}
        {screen.name === 'health' && <Health />}
        <TabBar lang={lang} tabs={CAREGIVER_TAB_IDS} active={caregiverTab(screen.name)} onSelect={selectTab} badges={{ home: alerts.length }}/>
      </div>
    </div>
  </AppContext.Provider>;
}
