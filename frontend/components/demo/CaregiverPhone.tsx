'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PATIENT_TZ } from '../../lib/caregiver/config';
import { activeAlerts, useSafeZone, type UiAlert } from '../../lib/caregiver/data';
import { alertTitle } from '../../lib/caregiver/home-banner';
import { DICTS } from '../../lib/caregiver/i18n';
import { appUrl, caregiverNotices, type LogEntry, type Notice } from '../../lib/demo/line-chat';
import LineChat from './LineChat';

const NO_DISMISSED = new Set<string>();
const t = DICTS.en;
const clock = (ms: number, opts: Intl.DateTimeFormatOptions) => new Date(ms).toLocaleString('en-GB', { ...opts, timeZone: PATIENT_TZ });
const ago = (at: number, now: number) => { const m = Math.max(0, Math.round((now - at) / 60_000)); return m < 1 ? 'now' : m < 60 ? `${m}m ago` : clock(at, { hour: '2-digit', minute: '2-digit' }); };

type Screen = { kind: 'home' } | { kind: 'app'; url: string; load: number } | { kind: 'line' };

/** Nok's phone: a home screen that gets SafeZone and LINE notifications as the demo runs. Tapping one, or the
 *  SafeZone icon, opens the caregiver app on the phone. */
export default function CaregiverPhone({ log }: { log: readonly LogEntry[] }) {
  const { data, now } = useSafeZone();
  const alerts = useMemo(() => activeAlerts(data, now, NO_DISMISSED), [data, now]);
  const live = useMemo(() => caregiverNotices(alerts, (a) => alertTitle(t, a as UiAlert), log), [alerts, log]);

  // Notifications stay until opened or cleared, like a real phone, even after the alert itself closes.
  const [kept, setKept] = useState<Notice[]>([]);
  const [cleared, setCleared] = useState<Set<string>>(() => new Set());
  const [banner, setBanner] = useState<Notice | null>(null);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (seen.current === null) { seen.current = new Set(live.map((n) => n.id)); setKept(live); return; }   // no banners for what was already there
    const fresh = live.filter((n) => !seen.current!.has(n.id));
    if (!fresh.length) return;
    fresh.forEach((n) => seen.current!.add(n.id));
    setKept((k) => [...fresh, ...k].sort((a, b) => b.at - a.at).slice(0, 30));
    setBanner(fresh[0]);
  }, [live]);
  useEffect(() => { if (!banner) return; const id = setTimeout(() => setBanner(null), 5000); return () => clearTimeout(id); }, [banner]);

  const [screen, setScreen] = useState<Screen>({ kind: 'home' });
  const [appOpened, setAppOpened] = useState(false);
  const loads = useRef(0);
  const notices = kept.filter((n) => !cleared.has(n.id));
  const familyChat = useMemo(() => log.filter((e) => e.side === 'family'), [log]);

  function openApp(alertKey?: string) { loads.current += 1; setAppOpened(true); setScreen({ kind: 'app', url: appUrl(alertKey), load: loads.current }); setBanner(null); }
  function openNotice(n: Notice) { setCleared((c) => new Set(c).add(n.id)); openApp(n.alertKey); }
  const lastApp = useRef<{ url: string; load: number }>({ url: appUrl(), load: 0 });
  if (screen.kind === 'app') lastApp.current = { url: screen.url, load: screen.load };

  return <div className={`ph ${screen.kind === 'home' ? '' : 'in-app'}`} aria-label="Nok's phone (caregiver)">
    <div className="ph-status"><span>{clock(now, { hour: '2-digit', minute: '2-digit' })}</span><span aria-hidden="true">●●●● 5G</span></div>

    {/* The app stays loaded behind the home screen, so going Home and back keeps its place. */}
    {appOpened && <iframe key={lastApp.current.load} className="ph-app" src={lastApp.current.url} title="SafeZone app" hidden={screen.kind !== 'app'} />}

    {screen.kind === 'line' && <div className="ph-app ph-line"><LineChat entries={familyChat} onBack={() => setScreen({ kind: 'home' })} empty="SafeZone's LINE notices to the family appear here." /></div>}

    {screen.kind === 'home' && <div className="ph-home">
      <p className="ph-date">{clock(now, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <p className="ph-time">{clock(now, { hour: '2-digit', minute: '2-digit' })}</p>
      <div className="ph-notes">
        {notices.length > 0 && <div className="ph-notes-head"><span>Notifications</span><button onClick={() => setCleared(new Set(kept.map((n) => n.id)))}>Clear</button></div>}
        {notices.map((n) => <NoticeCard key={n.id} n={n} now={now} onOpen={() => openNotice(n)} />)}
        {notices.length === 0 && <p className="ph-quiet">No notifications. They arrive here as the demo runs.</p>}
      </div>
      <div className="ph-dock">
        <button className="ph-icon" onClick={() => openApp()}><span className="ph-icon-img sz" /><span>SafeZone</span></button>
        <button className="ph-icon" onClick={() => setScreen({ kind: 'line' })}><span className="ph-icon-img line">LINE</span><span>LINE</span></button>
        <span className="ph-icon" aria-hidden="true"><span className="ph-icon-img call">✆</span><span>Phone</span></span>
        <span className="ph-icon" aria-hidden="true"><span className="ph-icon-img cam">◉</span><span>Camera</span></span>
      </div>
    </div>}

    {banner && <div className="ph-banner"><NoticeCard n={banner} now={now} onOpen={() => openNotice(banner)} /></div>}
    <button className="ph-homebar" onClick={() => setScreen({ kind: 'home' })} aria-label="Go to the home screen" title="Home screen" />
  </div>;
}

function NoticeCard({ n, now, onOpen }: { n: Notice; now: number; onOpen: () => void }) {
  return <button className="ph-note" onClick={onOpen}>
    <span className={`ph-note-icon ${n.app === 'safezone' ? 'sz' : 'line'}`} aria-hidden="true">{n.app === 'line' ? 'LINE' : ''}</span>
    <span className="ph-note-text"><span className="ph-note-top"><strong>{n.title}</strong><time>{ago(n.at, now)}</time></span><span>{n.body}</span></span>
  </button>;
}
