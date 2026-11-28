'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { companions, type LogEntry } from '../../lib/demo/line-chat';
import LineChat from './LineChat';

/** The companion's phone (Nam, Yai Boon, ...): their LINE chat with SafeZone, waiting behind Nok's phone and sliding out over the map. Its card
 *  buttons are recorded exactly like taps on real LINE, so the caregiver app's check-in status updates. */
export default function CompanionPhone({ log, loaded, onTap }: { log: readonly LogEntry[]; loaded: boolean; onTap: (token: string, action: string) => Promise<void> }) {
  const people = useMemo(() => companions(log), [log]);
  const [picked, setPicked] = useState<string | null>(null);
  const who = picked && people.includes(picked) ? picked : people[0] ?? null;
  const chat = useMemo(() => log.filter((e) => e.side === 'companion' && e.who === who), [log, who]);
  const [open, setOpen] = useState(false);

  // Slide out by itself when SafeZone sends a companion a new card, so the presenter sees the prompt arrive.
  const lastCard = useRef<number | null>(null);
  useEffect(() => {
    if (!loaded) return;                                   // cards already there when the page opened are not news
    const newest = [...log].reverse().find((e) => e.side === 'companion' && e.direction === 'bot' && e.message.type === 'template');
    if (lastCard.current !== null && newest && newest.id > lastCard.current) { setOpen(true); setPicked(newest.who); }
    lastCard.current = newest?.id ?? 0;
  }, [log, loaded]);

  return <aside className={`cp ${open ? 'open' : ''}`} aria-label="Companion's phone">
    <button className="cp-tab" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
      {open ? '›' : '‹'} <span>{who ? `${who}'s LINE` : 'Companion LINE'}</span>
      {!open && chat.length > 0 && <i className="cp-dot" aria-label="Has messages" />}
    </button>
    <div className="cp-phone">
      {people.length > 1 && <div className="cp-who" role="tablist" aria-label="Whose phone">
        {people.map((p) => <button key={p} role="tab" aria-selected={p === who} className={p === who ? 'on' : ''} onClick={() => setPicked(p)}>{p}</button>)}
      </div>}
      <LineChat entries={chat} onTap={onTap} empty="When an outing is planned, SafeZone's check-in cards for the companion arrive here. Tap a button to answer as them." />
    </div>
  </aside>;
}
