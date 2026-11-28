'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DICTS } from '../../lib/caregiver/i18n';
import { useEntryLanguage } from '../../lib/entry-i18n';
import { activeAlerts, localiseData, useSafeZone } from '../../lib/caregiver/data';
import { bellAlerts } from '../../lib/caregiver/bell';
import { AppContext, type Screen, type Session } from './context';
import Home from './Home';
import Timeline from './Timeline';
import { AlertScreen } from './Alerts';
import { CallScreen, ShareScreen } from './Help';
import { SettingsScreen, WhoScreen } from './Settings';
import ZoneEditor from './ZoneEditor';
import LabelPlace from './LabelPlace';
import Contacts from './Contacts';
import { OutingForm, OutingsScreen } from './Outings';
import CheckInFeed from '../checkins/CheckInFeed';
import BrandLogo from '../brand/BrandLogo';
import Health from './Health';
import TabBar from '../nav/TabBar';
import { CAREGIVER_TAB_IDS, caregiverRoot, caregiverSelect, caregiverTab } from '../../lib/tabs';
import { parentsOf, pathToScreen, screenToPath } from '../../lib/caregiver/routes';

const HOME: Screen = { name: 'home' };

/** How many app screens sit below the current history entry (0 = nothing in the app to go back to). */
function depth(): number {
  const sz = (window.history.state as { sz?: unknown } | null)?.sz;
  return typeof sz === 'number' ? sz : 0;
}

function push(s: Screen, sz: number, replace = false) {
  const state = { ...(window.history.state ?? {}), sz };
  // The demo console's phone frame opens the app with ?preview=1 (no sign-in); keep it so a refresh there still works.
  let url = screenToPath(s);
  if (new URLSearchParams(window.location.search).get('preview') === '1') url += (url.includes('?') ? '&' : '?') + 'preview=1';
  if (replace) window.history.replaceState(state, '', url);
  else window.history.pushState(state, '', url);
}

export default function CaregiverApp({ session = null }: { session?: Session | null }) {
  const { data: raw, error, loaded, now, markFound, acknowledge, saveZones, savePlaces, saveContacts, saveOuting, outingEvent, askCompanion } = useSafeZone();
  const { lang, setLang, t: entry } = useEntryLanguage();
  const [screen, setScreen] = useState<Screen>(HOME);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());

  // The URL is the source of truth for the screen, so Back, refresh and links from LINE all work.
  useEffect(() => {
    const target = pathToScreen(window.location.pathname, window.location.search) ?? HOME;
    if (target.name !== 'home' && depth() === 0) {
      // A deep link (or a refresh): put the screens underneath into history so Back stays in the app.
      const parents = parentsOf(target);
      parents.forEach((p, i) => push(p, i, i === 0));
      push(target, parents.length);
    } else if (target.name === 'home' && window.location.pathname !== screenToPath(HOME)) {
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
  const selectTab = useCallback((tab: Parameters<typeof caregiverSelect>[1]) => {
    const root = { name: caregiverRoot(tab) } as Screen;
    const current = pathToScreen(window.location.pathname, window.location.search) ?? HOME;
    if (caregiverSelect([current], tab, () => root)[0] === current) return;   // already at this tab's root
    if (root.name === 'home') {
      // Home sits at the bottom of the app's history, so going there is going back all the way.
      if (depth() > 0) { window.history.go(-depth()); return; }
      push(HOME, 0, true); setScreen(HOME);
    } else go(root);
    window.scrollTo(0, 0);
  }, [go]);
  const dismiss = useCallback((key: string) => setDismissed((d) => new Set(d).add(key)), []);
  const data = useMemo(() => localiseData(raw, lang), [raw, lang]);
  // Act-now only: the bell, the Home banner and the Home badge. Detours and old signals stay off it.
  const alerts = useMemo(() => bellAlerts(activeAlerts(data, now, dismissed)), [data, now, dismissed]);

  const ctx = { t: DICTS[lang], lang, setLang, data, error, loaded, now, alerts, dismiss, markFound, acknowledge, saveZones, savePlaces, saveContacts, saveOuting, outingEvent, askCompanion, session, go, back };

  return <AppContext.Provider value={ctx}>
    <div className="cg-shell" lang={lang === 'th' ? 'th' : 'en-GB'}>
      <div className="cg-phone">
        <div className="cg-logo-header"><BrandLogo size="compact"/></div>
        {screen.name === 'home' && <Home />}
        {screen.name === 'timeline' && <Timeline />}
        {screen.name === 'story' && <CheckInFeed/>}
        {screen.name === 'call' && <CallScreen at={screen.at} />}
        {screen.name === 'share' && <ShareScreen />}
        {screen.name === 'alert' && <AlertScreen key={screen.key ?? 'first'} alertKey={screen.key} />}
        {screen.name === 'settings' && <SettingsScreen />}
        {screen.name === 'who' && <WhoScreen />}
        {screen.name === 'zones' && <ZoneEditor />}
        {screen.name === 'place' && <LabelPlace />}
        {screen.name === 'contacts' && (loaded ? <Contacts /> : <div className="cg-page"><p role={error ? 'alert' : 'status'}>{error ? DICTS[lang].apiDown : entry.loading}</p></div>)}
        {screen.name === 'outings' && <OutingsScreen />}
        {screen.name === 'outing' && <OutingForm key={screen.id ?? 'new'} id={screen.id} />}
        {screen.name === 'health' && <Health />}
        <TabBar lang={lang} tabs={CAREGIVER_TAB_IDS} active={caregiverTab(screen.name)} onSelect={selectTab} badges={{ home: alerts.length }}/>
      </div>
    </div>
  </AppContext.Provider>;
}
