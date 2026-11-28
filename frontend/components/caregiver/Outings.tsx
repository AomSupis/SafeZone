'use client';
import { clockNow } from '../../lib/caregiver/clock';
import { useState } from 'react';
import { Calendar, Clock, Pin, Plus, Shield, Users } from './Icons';
import { BackBar } from './ui';
import { useApp } from './context';
import { CARE_CIRCLE, CAREGIVER_NAME, COMPANIONS, PATIENT_TZ } from '../../lib/caregiver/config';
import { fmtDay, fmtTime, LIVE_PHASES, upcomingOutings, zonedIso, zonedParts, type Outing } from '../../lib/caregiver/outings';
import { localise } from '../../lib/caregiver/patient';

const minutes = (iso: string, by: number) => new Date(new Date(iso).getTime() + by * 60_000).toISOString();

function Row({ o }: { o: Outing }) {
  const { t, lang, go } = useApp();
  return <button type="button" className="cg-card cg-row cg-outing-row" onClick={() => go({ name: 'outing', id: o.id })}>
    <span className="cg-option-text">
      <strong>{o.title}</strong>
      <span>{fmtDay(o.start, lang, o.tz)} · {fmtTime(o.start, lang, o.tz)}–{fmtTime(o.end, lang, o.tz)} · {t.withName(o.companion_name)}</span>
      {o.repeat === 'weekly' && <span className="cg-accent">{t.repeatsWeekly}</span>}
    </span>
  </button>;
}

function LiveCard({ o }: { o: Outing }) {
  const { t, lang, go, outingEvent } = useApp();
  const [busy, setBusy] = useState(false);
  async function act(kind: 'ended' | 'extended') {
    setBusy(true);
    try { await outingEvent(o.id, kind, 30); } catch { /* the next poll shows the real state */ } finally { setBusy(false); }
  }
  return <div className="cg-card cg-outing-live">
    <button type="button" className="cg-outing-head" onClick={() => go({ name: 'outing', id: o.id })}>
      <strong>{o.title}</strong><span className="cg-chip cg-chip-green">{t.onNow}</span>
    </button>
    <p className="cg-iconline"><Clock size={16} />{fmtTime(o.start, lang, o.tz)}–{fmtTime(o.end, lang, o.tz)} · {t.withName(o.companion_name)}</p>
    <p className="cg-iconline"><Shield size={16} />{t.zoneOpenUntil(o.place_name, fmtTime(o.closes_at, lang, o.tz))}</p>
    <div className="cg-grid-2">
      <button type="button" className="cg-btn cg-btn-outline cg-btn-sm" disabled={busy} onClick={() => void act('extended')}>{t.extend(30)}</button>
      <button type="button" className="cg-btn cg-btn-outline cg-btn-sm" disabled={busy} onClick={() => void act('ended')}>{t.endOuting}</button>
    </div>
  </div>;
}

export function OutingsScreen() {
  const { t, data, go } = useApp();
  const live = data.outings.filter((o) => LIVE_PHASES.includes(o.phase));
  const upcoming = upcomingOutings(data.outings);
  const earlier = data.outings.filter((o) => !LIVE_PHASES.includes(o.phase) && o.phase !== 'upcoming').sort((a, b) => b.start.localeCompare(a.start));
  return <div className="cg-page cg-has-fab cg-outings-page">
    <BackBar title={<h1 className="cg-h2 cg-inline">{t.outings}</h1>} label={t.backToMap} />
    <p className="cg-p">{t.outingsIntro}</p>
    {live.length > 0 && <section className="cg-group"><h2>{t.today}</h2>{live.map((o) => <LiveCard key={o.id} o={o} />)}</section>}
    {upcoming.length > 0 && <section className="cg-group"><h2>{t.comingUp}</h2>{upcoming.map((o) => <Row key={o.id} o={o} />)}</section>}
    {earlier.length > 0 && <section className="cg-group"><h2>{t.earlier}</h2>{earlier.map((o) => <Row key={o.id} o={o} />)}</section>}
    {data.outings.length === 0 && <p className="cg-p cg-empty">{t.noOutings}</p>}
    {/* Floating "Plan outing": sticks just above the tab bar while the list scrolls, so it never needs a scroll to reach. */}
    <div className="cg-fab-wrap">
      <button type="button" className="cg-btn cg-btn-primary cg-fab" onClick={() => go({ name: 'outing', id: null })}><Plus size={20} />{t.planOuting}</button>
    </div>
  </div>;
}

function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return <div className="cg-seg cg-seg-fit" role="group" aria-label={label}>
    {options.map((o) => <button key={String(o.v)} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.label}</button>)}
  </div>;
}

function LinkPanel({ o }: { o: Outing }) {
  const { t, lang } = useApp();
  const [copied, setCopied] = useState(false);
  const url = `${typeof window === 'undefined' ? '' : window.location.origin}/checkin/${o.companion_token}`;
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); } catch { setCopied(false); }
  }
  return <div className="cg-card cg-link-panel">
    <strong>{t.linkHead(localise(o.companion_name, lang))}</strong>
    <code className="cg-url">{url}</code>
    <div className="cg-grid-2">
      <button type="button" className="cg-btn cg-btn-outline cg-btn-sm" onClick={() => void copy()}>{copied ? t.linkCopied : t.linkCopy}</button>
      <a className="cg-btn cg-btn-outline cg-btn-sm" href={`https://line.me/R/share?text=${encodeURIComponent(`${o.title}\n${url}`)}`} target="_blank" rel="noopener noreferrer">{t.linkLine}</a>
    </div>
    <p className="cg-small cg-muted">{t.linkNote}</p>
  </div>;
}

export function OutingForm({ id }: { id: string | null }) {
  const { t, lang, data, saveOuting, outingEvent, back } = useApp();
  const existing = id ? data.outings.find((o) => o.id === id) ?? null : null;
  const startParts = existing ? zonedParts(existing.start, PATIENT_TZ) : null;
  const endParts = existing ? zonedParts(existing.end, PATIENT_TZ) : null;
  const firstPlace = data.places.find((p) => p.kind !== 'home') ?? null;

  const [title, setTitle] = useState(existing?.title ?? '');
  const [place, setPlace] = useState<{ name: string; latitude: number; longitude: number } | null>(
    existing ? { name: existing.place_name, latitude: existing.latitude, longitude: existing.longitude } : firstPlace);
  const [radius, setRadius] = useState(existing?.radius_m ?? 150);
  const [date, setDate] = useState(startParts?.date ?? zonedParts(new Date(clockNow()).toISOString(), PATIENT_TZ).date);
  const [from, setFrom] = useState(startParts?.time ?? '12:00');
  const [until, setUntil] = useState(endParts?.time ?? '15:00');
  const [repeat, setRepeat] = useState<'once' | 'weekly'>(existing?.repeat ?? 'once');
  const [companion, setCompanion] = useState(existing?.companion_name ?? CARE_CIRCLE[0]?.name[lang] ?? '');
  const [travel, setTravel] = useState(existing?.travel_min ?? 30);
  const [checkin, setCheckin] = useState(existing?.checkin_interval_min ?? 30);
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed' | 'title' | 'place' | 'order'>('idle');
  const [saved, setSaved] = useState<Outing | null>(existing);

  const startIso = zonedIso(date, from, PATIENT_TZ);
  const endIso = zonedIso(date, until, PATIENT_TZ);
  const opens = fmtTime(minutes(startIso, -15), lang, PATIENT_TZ);
  const closes = fmtTime(minutes(endIso, 30), lang, PATIENT_TZ);

  async function save() {
    if (!title.trim()) { setStatus('title'); return; }
    if (!place) { setStatus('place'); return; }
    if (endIso <= startIso) { setStatus('order'); return; }
    setStatus('saving');
    try {
      const result = await saveOuting(existing?.id ?? null, {
        title: title.trim(), place_name: place.name, latitude: place.latitude, longitude: place.longitude, radius_m: radius,
        start: startIso, end: endIso, repeat, tz: PATIENT_TZ, companion_name: companion.trim(), checkin_interval_min: checkin, travel_min: travel,
      });
      setSaved(result);
      setStatus('idle');
      if (existing) back();
    } catch { setStatus('failed'); }
  }

  async function cancel() {
    if (!existing) return;
    try { await outingEvent(existing.id, 'cancelled'); back(); } catch { setStatus('failed'); }
  }

  const message = status === 'failed' ? t.fFail : status === 'title' ? t.fNeedTitle : status === 'place' ? t.fNeedPlace : status === 'order' ? t.fEndsBefore : '';
  return <div className="cg-page cg-outings-page">
    <BackBar title={<h1 className="cg-h2 cg-inline">{existing ? t.formEdit : t.formNew}</h1>} label={t.outings} />

    <div className="cg-field"><label htmlFor="o-title">{t.fWhat}</label>
      <input id="o-title" type="text" value={localise(title, lang)} maxLength={80} placeholder={t.fWhatPh} aria-invalid={status === 'title'} onChange={(e) => setTitle(e.target.value)} /></div>

    <div className="cg-field"><label>{t.fWhere}</label>
      {data.places.length === 0 ? <p className="cg-small cg-muted">{t.fNoPlaces}</p> : <div className="cg-chip-row">
        {data.places.map((p) => <button key={p.name} type="button" className="cg-pick" aria-pressed={place?.latitude === p.latitude && place?.longitude === p.longitude} onClick={() => setPlace(p)}><Pin size={16} />{p.name}</button>)}
      </div>}
      <span className="cg-small cg-muted">{t.fRadius}</span>
      <Seg label={t.fRadius} value={radius} onChange={setRadius} options={[100, 150, 250, 500].map((v) => ({ v, label: t.metres(v) }))} />
    </div>

    <div className="cg-field"><label>{t.fWhen}</label>
      <div className="cg-grid-3">
        <input type="date" aria-label={t.fDate} value={date} onChange={(e) => setDate(e.target.value)} />
        <input type="time" aria-label={t.fFrom} value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="time" aria-label={t.fUntil} value={until} onChange={(e) => setUntil(e.target.value)} />
      </div>
      <Seg label={t.fRepeat} value={repeat} onChange={setRepeat} options={[{ v: 'once', label: t.onceOnly }, { v: 'weekly', label: t.repeatsWeekly }]} />
    </div>

    <div className="cg-field"><label htmlFor="o-with"><Users size={16} /> {t.fWith}</label>
      <div className="cg-chip-row">
        {[{ id: 'me', name: CAREGIVER_NAME }, ...CARE_CIRCLE, ...COMPANIONS].map((c) => <button key={c.id} type="button" className="cg-pick" aria-pressed={localise(companion, lang) === c.name[lang]} onClick={() => setCompanion(c.name[lang])}>{c.name[lang]}</button>)}
      </div>
      <input id="o-with" type="text" value={localise(companion, lang)} maxLength={80} onChange={(e) => setCompanion(e.target.value)} />
    </div>

    <div className="cg-grid-2">
      <div className="cg-field"><label>{t.fTravel}</label>
        <Seg label={t.fTravel} value={travel} onChange={setTravel} options={[15, 30, 45, 60].map((v) => ({ v, label: String(v) }))} /></div>
      <div className="cg-field"><label>{t.fCheck}</label>
        <Seg label={t.fCheck} value={checkin} onChange={setCheckin} options={[{ v: 0, label: t.fOff }, { v: 15, label: '15' }, { v: 30, label: '30' }, { v: 60, label: '60' }]} /></div>
    </div>
    <p className="cg-small cg-muted">{t.fNote}</p>

    {saved && <LinkPanel o={saved} />}

    <div className="cg-bottom">
      <p className="cg-small cg-iconline"><Calendar size={16} />{place ? t.fRule(localise(place.name, lang), opens, closes) : t.fNoPlaces}</p>
      {message && <p role="alert" className="cg-error">{message}</p>}
      <button type="button" className="cg-btn cg-btn-primary cg-btn-xl" disabled={status === 'saving'} onClick={() => void save()}>{status === 'saving' ? t.fSaving : t.fSave}</button>
      {existing && <button type="button" className="cg-btn cg-btn-text" onClick={() => void cancel()}>{t.fCancel}</button>}
    </div>
  </div>;
}


