'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DICTS, type Lang } from '../../lib/caregiver/i18n';
import { activeAlerts, localiseData, useSafeZone } from '../../lib/caregiver/data';
import { AppContext, type Screen } from './context';
import Home from './Home';
import History from './History';
import { AlertScreen } from './Alerts';
import { CallScreen, ShareScreen } from './Help';
import { SettingsScreen, WhoScreen } from './Settings';
import ZoneEditor from './ZoneEditor';
import LabelPlace from './LabelPlace';
import Contacts from './Contacts';
import { OutingForm, OutingsScreen } from './Outings';
import Health from './Health';

const LANG_KEY = 'safezone.lang';

export default function CaregiverApp() {
  const { data: raw, error, loaded, now, markFound, acknowledge, saveZones, savePlaces, saveContacts, saveOuting, outingEvent, askCompanion } = useSafeZone();
  const [lang, setLangState] = useState<Lang>('en');
  const [stack, setStack] = useState<Screen[]>([{ name: 'home' }]);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LANG_KEY);
      if (saved === 'en' || saved === 'th') setLangState(saved);
    } catch { /* storage unavailable: keep English */ }
  }, []);

  useEffect(() => { document.documentElement.lang = lang === 'th' ? 'th' : 'en-GB'; }, [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { window.localStorage.setItem(LANG_KEY, l); } catch { /* ignore */ }
  }, []);

  const go = useCallback((s: Screen) => { setStack((st) => [...st, s]); window.scrollTo(0, 0); }, []);
  const back = useCallback(() => setStack((st) => (st.length > 1 ? st.slice(0, -1) : st)), []);
  const dismiss = useCallback((key: string) => setDismissed((d) => new Set(d).add(key)), []);
  const data = useMemo(() => localiseData(raw, lang), [raw, lang]);
  const alerts = useMemo(() => activeAlerts(data, now, dismissed), [data, now, dismissed]);

  const ctx = { t: DICTS[lang], lang, setLang, data, error, loaded, now, alerts, dismiss, markFound, acknowledge, saveZones, savePlaces, saveContacts, saveOuting, outingEvent, askCompanion, go, back };
  const screen = stack[stack.length - 1];

  return <AppContext.Provider value={ctx}>
    <div className="cg-shell" lang={lang === 'th' ? 'th' : 'en-GB'}>
      <div className="cg-phone">
        {screen.name === 'home' && <Home />}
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
      </div>
    </div>
  </AppContext.Provider>;
}
