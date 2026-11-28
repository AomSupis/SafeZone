'use client';
import { clockNow } from '../../lib/caregiver/clock';
import type { ReactNode } from 'react';
import { Back, Phone } from './Icons';
import { useApp } from './context';
import { PERSON, telHref } from '../../lib/caregiver/config';

export function BackBar({ title, label }: { title?: ReactNode; label?: string }) {
  const { back, t } = useApp();
  return <div className="cg-bar">
    <button type="button" className="cg-round" onClick={back} aria-label={label ?? t.back}><Back /></button>
    {title && <span className="cg-bar-title">{title}</span>}
  </div>;
}

export function LangToggle({ long }: { long?: boolean }) {
  const { lang, setLang } = useApp();
  return <div className="cg-seg" role="group" aria-label="Language / ภาษา">
    <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>{long ? 'English' : 'EN'}</button>
    <button type="button" aria-pressed={lang === 'th'} onClick={() => setLang('th')} lang="th">ไทย</button>
  </div>;
}

export function Avatar({ initial, colour, size = 40 }: { initial: string; colour: string; size?: number }) {
  return <span className="cg-avatar" style={{ background: colour, width: size, height: size, fontSize: size * 0.4 }}>{initial}</span>;
}

/** Rings Mum's mobile (tracker-only tier) and opens the "did she answer?" follow-up. */
export function CallMumButton({ variant = 'primary', sub, label, className = '' }: { variant?: 'primary' | 'compact'; sub?: boolean; label?: string; className?: string }) {
  const { t, go } = useApp();
  const href = telHref(PERSON.phone);
  const text = label ?? t.call;
  return <a className={`cg-btn cg-btn-primary ${variant === 'primary' ? 'cg-btn-xl' : ''} ${className}`} href={href ?? undefined} role={href ? undefined : 'button'} tabIndex={0}
    onClick={() => go({ name: 'call', at: new Date(clockNow()).toISOString() })}
    onKeyDown={(e) => { if (!href && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go({ name: 'call', at: new Date(clockNow()).toISOString() }); } }}>
    <Phone size={variant === 'primary' ? 24 : 20} />
    {sub ? <span className="cg-btn-stack"><span>{text}</span><small>{t.callSub}</small></span> : text}
  </a>;
}

export function Badge({ tone, children }: { tone: 'urgent' | 'heads' | 'check'; children: ReactNode }) {
  return <span className={`cg-badge cg-badge-${tone}`}>{children}</span>;
}
