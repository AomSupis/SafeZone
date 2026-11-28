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
import { parentsOf, pathToScreen, screenToPath } from '../../lib/caregiver/routes';

const LANG_KEY = 'safezone.lang';
const HOME: Screen = { name: 'home' };

/** How many app screens sit below the current history entry (0 = nothing in the app to go back to). */
function depth(): number {
  const sz = (window.history.state as { sz?: unknown } | null)?.sz;
  return typeof sz === 'number' ? sz : 0;
}

function push(s: Screen, sz: number, replace = false) {
  const state = { ...(window.history.state ?? {}), sz };
  if (replace) window.history.replaceState(state, '', screenToPath(s));
  else window.history.pushState(state, '', screenToPath(s));
}

export default function CaregiverApp() {
  const { data: raw, error, loaded, now, markFound, acknowledge, saveZones, savePlaces, saveContacts, saveOuting, outingEvent, askCompanion } = useSafeZone();
  const [lang, setLangState] = useState<Lang>('en');
  const [screen, setScreen] = useState<Screen>(HOME);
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

  // The URL is the source of truth for the screen, so Back, refresh and links from LINE all work.
  useEffect(() => {
    const target = pathToScreen(window.location.pathname, window.location.search) ?? HOME;
    if (target.name !== 'home' && depth() === 0) {
      // A deep link (or a refresh): put the screens underneath into history so Back stays in the app.
      const parents = parentsOf(target);
      parents.forEach((p, i) => push(p, i, i === 0));
      push(target, parents.length);
    } else if (target.name === 'home' && window.location.pathname !== '/') {
      push(HOME, 0, true);                                    // an unknown in-app path shows Home
    }
    setScreen(target);
    const onPop = () => { setScreen(pathToScreen(window.location.pathname, window.location.search) ?? HOME); window.scrollTo(0, 0); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const go = useCallback((s: Screen) => { push(s, depth() + 1); setScreen(s); window.scrollTo(0, 0); }, []);
  const back = useCallback(() => {
    if (depth() > 0) { window.history.back(); return; }
    const parents = parentsOf(pathToScreen(window.location.pathname, window.location.search) ?? HOME);
    const parent = parents[parents.length - 1] ?? HOME;
    push(parent, 0, true);
    setScreen(parent);
  }, []);
  const dismiss = useCallback((key: string) => setDismissed((d) => new Set(d).add(key)), []);
  const data = useMemo(() => localiseData(raw, lang), [raw, lang]);
  const alerts = useMemo(() => activeAlerts(data, now, dismissed), [data, now, dismissed]);

  const ctx = { t: DICTS[lang], lang, setLang, data, error, loaded, now, alerts, dismiss, markFound, acknowledge, saveZones, savePlaces, saveContacts, saveOuting, outingEvent, askCompanion, go, back };

  return <AppContext.Provider value={ctx}>
    <div className="cg-shell" lang={lang === 'th' ? 'th' : 'en-GB'}>
      <div className="cg-phone">
        {screen.name === 'home' && <Home />}
        {screen.name === 'history' && <History />}
        {screen.name === 'call' && <CallScreen at={screen.at} />}
        {screen.name === 'share' && <ShareScreen />}
        {screen.name === 'alert' && <AlertScreen key={screen.key ?? 'first'} alertKey={screen.key} />}
        {screen.name === 'settings' && <SettingsScreen />}
        {screen.name === 'who' && <WhoScreen />}
        {screen.name === 'zones' && <ZoneEditor />}
        {screen.name === 'place' && <LabelPlace />}
        {screen.name === 'contacts' && <Contacts />}
        {screen.name === 'outings' && <OutingsScreen />}
        {screen.name === 'outing' && <OutingForm key={screen.id ?? 'new'} id={screen.id} />}
      </div>
    </div>
  </AppContext.Provider>;
}
