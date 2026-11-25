'use client';
import { useMemo, useState } from 'react';
import { Chevron, Nav, Phone, Plus, Retry, ShieldPlain, Users } from './Icons';
import { Avatar, BackBar } from './ui';
import { useApp } from './context';
import { CARE_CIRCLE, EMERGENCY_NUMBER, OFFICIAL_ACCOUNTS, PERSON, telHref } from '../../lib/caregiver/config';
import { ageSeconds, clockTime, directionsUrl, mapsUrl } from '../../lib/caregiver/data';

export function CallScreen({ at }: { at: string }) {
  const { t, lang, data, now, back, go } = useApp();
  const mum = telHref(PERSON.phone);
  const emergency = telHref(EMERGENCY_NUMBER);
  const latest = data.latest;
  return <div className="cg-page">
    <BackBar label={t.backToMap} />
    <div className="cg-card cg-call-card">
      <Avatar initial={PERSON.initial} colour="#6B3F69" size={64} />
      <div><h1 className="cg-h2">{t.callTitle}</h1><p className="cg-muted">{t.callSub2(clockTime(at, lang))}</p></div>
    </div>
    <button type="button" className="cg-btn cg-btn-outline cg-btn-left" onClick={back}>{t.callFine}</button>
    <h2 className="cg-h3">{t.next}</h2>
    <div className="cg-list">
      <a className="cg-btn cg-btn-primary cg-btn-left" href={mum ?? undefined} onClick={mum ? undefined : (e) => e.preventDefault()}><Retry size={24} />{t.again}</a>
      {data.contacts.length === 0 && <button type="button" className="cg-option" onClick={() => go({ name: 'contacts' })}>
        <span className="cg-ico-tile"><Phone size={20} /></span>
        <span className="cg-option-text"><strong>{t.ecSetUp}</strong><span>{t.ecEmpty}</span></span>
        <Chevron size={20} />
      </button>}
      {data.contacts.map((c, i) => {
        const href = telHref(c.phone);
        return <a key={`${c.name}-${i}`} className="cg-option" href={href ?? undefined} aria-disabled={!href}>
          <Avatar initial={c.name.slice(0, 1).toUpperCase()} colour={CONTACT_COLOURS[i % CONTACT_COLOURS.length]} />
          <span className="cg-option-text"><strong>{t.callPerson(c.name)}</strong><span>{[c.role, c.notes].filter(Boolean).join(' · ')}</span></span>
          <span className="cg-brand-ico"><Phone size={20} /></span>
        </a>;
      })}
      {latest && <a className="cg-option" href={directionsUrl(latest)} target="_blank" rel="noopener noreferrer">
        <span className="cg-ico-tile"><Nav size={20} /></span>
        <span className="cg-option-text"><strong>{t.go}</strong><span>{t.goSub(t.ago(ageSeconds(latest.timestamp, now)))}</span></span>
      </a>}
      <button type="button" className="cg-option" onClick={() => go({ name: 'share' })}>
        <span className="cg-ico-tile"><Users size={20} /></span>
        <span className="cg-option-text"><strong>{t.shareLive}</strong><span>{t.shareLiveSub}</span></span>
        <Chevron size={20} />
      </button>
    </div>
    <div className="cg-bottom">
      <p className="cg-small cg-muted">{t.danger}</p>
      <a className="cg-btn cg-btn-danger" href={emergency ?? undefined} aria-disabled={!emergency}>{t.emergency}</a>
    </div>
  </div>;
}

const CONTACT_COLOURS = ['#5B6B8C', '#6E7F4E', '#7A6F68', '#8A5A44', '#4E6E7F'];

type Recipient = { id: string; name: string; detail: string; kind: 'official' | 'contact' | 'any'; href: ((text: string) => string) | null; best?: boolean; initial?: string; colour?: string };

export function ShareScreen() {
  const { t, lang, data, now } = useApp();
  const latest = data.latest;
  const [sel, setSel] = useState<Record<string, boolean>>({ community: true });
  const [agreed, setAgreed] = useState(false);
  const [note, setNote] = useState('');
  const [prepared, setPrepared] = useState(false);

  const lineShare = (text: string) => `https://line.me/R/share?text=${encodeURIComponent(text)}`;
  const recipients: Recipient[] = useMemo(() => [
    ...OFFICIAL_ACCOUNTS.map((o): Recipient => ({
      id: o.id, kind: 'official', best: o.best, name: o.name[lang], detail: o.basicId ? o.detail[lang] : t.notSetUp,
      href: o.basicId ? (text) => `https://line.me/R/oaMessage/${encodeURIComponent(o.basicId!)}/?${encodeURIComponent(text)}` : null,
    })),
    ...CARE_CIRCLE.map((c): Recipient => ({ id: c.id, kind: 'contact', name: c.name[lang], detail: c.role[lang], initial: c.initial, colour: c.colour, href: lineShare })),
    { id: 'any', kind: 'any', name: t.pickLine, detail: t.pickLineSub, href: lineShare },
  ], [lang, t]);

  const chosen = recipients.filter((r) => sel[r.id] && r.href);
  const names = chosen.map((r) => r.name.replace(/[[\]]/g, ''));
  const who = !names.length ? t.nobody : names.length <= 2 ? names.join(t.and) : names.slice(0, 2).join(', ') + t.more(names.length - 2);
  const ok = agreed && chosen.length > 0 && !!latest;
  const toggle = (id: string) => { setSel((s) => ({ ...s, [id]: !s[id] })); setAgreed(false); setPrepared(false); };
  const message = latest ? t.msg(PERSON.fullName[lang], clockTime(latest.timestamp, lang), mapsUrl(latest), note.trim()) : '';

  const row = (r: Recipient) => <label key={r.id} className={`cg-check-row ${r.href ? '' : 'is-off'}`}>
    <input type="checkbox" checked={!!sel[r.id] && !!r.href} disabled={!r.href} onChange={() => toggle(r.id)} />
    {r.kind === 'official' ? <span className="cg-ico-tile cg-ico-neutral"><ShieldPlain size={20} /></span>
      : r.kind === 'contact' ? <Avatar initial={r.initial!} colour={r.colour!} size={36} />
      : <span className="cg-ico-tile cg-ico-neutral"><Plus size={18} /></span>}
    <span className="cg-option-text"><strong>{r.name}</strong><span>{r.detail}</span></span>
    {r.best && <span className="cg-mini-badge">{t.best}</span>}
  </label>;

  return <div className="cg-page">
    <BackBar title={t.shareBar} />
    <div>
      <h1 className="cg-h2">{t.shareTitle}</h1>
      <p className="cg-muted cg-small">{latest ? t.shareSub(t.ago(ageSeconds(latest.timestamp, now))) : t.waiting}</p>
    </div>
    <section className="cg-group"><h2>{t.offHead}</h2><div className="cg-card cg-card-flush">{recipients.filter((r) => r.kind === 'official').map(row)}</div></section>
    <section className="cg-group"><h2>{t.peopleHead}</h2><div className="cg-card cg-card-flush">{recipients.filter((r) => r.kind !== 'official').map(row)}</div></section>
    <div className="cg-field">
      <label htmlFor="cg-note">{t.note}</label>
      <textarea id="cg-note" rows={2} value={note} placeholder={t.notePh} onChange={(e) => { setNote(e.target.value); setPrepared(false); }} />
    </div>
    <label className={`cg-consent ${ok ? 'is-on' : ''}`}>
      <input type="checkbox" checked={agreed && chosen.length > 0} disabled={!chosen.length} onChange={() => { setAgreed((a) => !a); setPrepared(false); }} />
      <span>{t.consent(who)}</span>
    </label>
    <div className="cg-bottom">
      {!prepared ? <button type="button" className="cg-btn cg-btn-primary cg-btn-xl" disabled={!ok} onClick={() => setPrepared(true)}>
        {!chosen.length ? t.pickOne : !agreed ? t.tick : t.prepare(chosen.length)}
      </button> : <>
        <p className="cg-small cg-muted">{t.sendHint}</p>
        {chosen.map((r) => <a key={r.id} className="cg-btn cg-btn-primary" href={r.href!(message)} target="_blank" rel="noopener noreferrer">{t.sendTo(r.name.replace(/[[\]]/g, ''))}</a>)}
      </>}
    </div>
  </div>;
}
