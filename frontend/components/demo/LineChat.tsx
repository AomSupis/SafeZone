'use client';
import { useEffect, useRef, useState } from 'react';
import { PATIENT_TZ } from '../../lib/caregiver/config';
import { buttonTap, type LogEntry } from '../../lib/demo/line-chat';

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: PATIENT_TZ });

/** A LINE chat with SafeZone's Official Account. Card buttons call onTap, which records the tap like real LINE. */
export default function LineChat({ entries, onTap, onBack, empty }: {
  entries: readonly LogEntry[];
  onTap?: (token: string, action: string) => Promise<void>;
  onBack?: () => void;
  empty: string;
}) {
  const end = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState('');
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [entries.length]);

  async function press(id: number, token: string, action: string) {
    if (!onTap || busy) return;
    setBusy(`${id}:${action}`);
    try { await onTap(token, action); } finally { setBusy(''); }
  }

  return <div className="ln">
    <header className="ln-head">
      {onBack ? <button className="ln-back" onClick={onBack} aria-label="Back">‹</button> : <span className="ln-back" aria-hidden="true">‹</span>}
      <span className="ln-avatar" aria-hidden="true" />
      <strong>SafeZone</strong><span className="ln-badge" title="LINE Official Account">✓</span>
    </header>
    <div className="ln-body" aria-live="polite">
      {entries.length === 0 && <p className="ln-empty">{empty}</p>}
      {entries.map((e) => e.direction === 'user'
        ? <div key={e.id} className="ln-row me"><time>{time(e.at)}</time><p className="ln-bubble me">{e.message.type === 'text' ? e.message.text : e.message.altText}</p></div>
        : <div key={e.id} className="ln-row"><span className="ln-avatar sm" aria-hidden="true" />
          {e.message.type === 'text'
            ? <p className="ln-bubble">{e.message.text}</p>
            : <div className="ln-card">
              <p>{e.message.template.text}</p>
              {e.message.template.actions.map((a) => {
                const tap = buttonTap(a);
                return <button key={a.label} disabled={!onTap || !tap || busy !== ''} onClick={() => tap && void press(e.id, tap.token, tap.action)}>
                  {busy === `${e.id}:${tap?.action}` ? 'Sending…' : a.label}
                </button>;
              })}
            </div>}
          <time>{time(e.at)}</time></div>)}
      <div ref={end} />
    </div>
    <footer className="ln-foot" aria-hidden="true"><span>Aa</span></footer>
  </div>;
}
