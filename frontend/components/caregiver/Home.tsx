'use client';
import { useState } from 'react';
import MapView from './MapView';
import { Bell, Clock, Down, Gear, Locate, Nav, NoSignal, Pin, Shield, Warn } from './Icons';
import { Avatar, CallMumButton, LangToggle } from './ui';
import { useApp } from './context';
import { CARE_CIRCLE, PERSON } from '../../lib/caregiver/config';
import { ageSeconds, directionsUrl, edgeDistance, isStale, nearbyPlace, primaryZone } from '../../lib/caregiver/data';
import type { Dict } from '../../lib/caregiver/i18n';
import type { Place, Risk } from '../../lib/caregiver/data';

/** "Near Tom's house" when a labelled place is close, otherwise where she is relative to her zone. */
export function placeText(t: Dict, risk: Risk | null, near?: Place | null): string {
  if (near) return t.nearPlace(near.name);
  const zone = primaryZone(risk);
  if (!risk || !zone) return t.placeUnknown;
  if (risk.geofence_state === 'inside') return t.placeInside(zone.name);
  if (risk.geofence_state === 'outside') return t.placeOutside(Math.max(1, Math.round(edgeDistance(zone))), zone.name);
  if (risk.geofence_state === 'uncertain') return t.placeEdge(zone.name);
  return t.placeUnknown;
}

export default function Home() {
  const { t, lang, data, error, loaded, now, alerts, go } = useApp();
  const [centre, setCentre] = useState(0);
  const { latest, risk } = data;
  const stale = isStale(latest, now);
  const zone = primaryZone(risk);
  const near = nearbyPlace(latest, data.places);
  const age = latest ? t.ago(ageSeconds(latest.timestamp, now)) : '';
  const names = [t.you, ...CARE_CIRCLE.map((c) => c.name[lang])];
  const following = t.following(names.length > 2 ? `${names.slice(0, -1).join(', ')}${t.and}${names.at(-1)}` : names.join(t.and));

  let chip = null;
  if (latest && stale) chip = <span className="cg-chip cg-chip-grey"><NoSignal size={16} />{t.mayBeOld}</span>;
  else if (risk?.geofence_state === 'inside' && zone) chip = <span className="cg-chip cg-chip-green"><Shield size={16} />{t.inZone(zone.name)}</span>;
  else if (risk?.geofence_state === 'outside') chip = <span className="cg-chip cg-chip-red"><Warn size={16} />{t.outside}</span>;
  else if (risk?.geofence_state === 'uncertain') chip = <span className="cg-chip cg-chip-grey">{t.nearEdge}</span>;
  else if (risk?.geofence_state === 'unconfigured') chip = <span className="cg-chip cg-chip-grey">{t.noZone}</span>;

  return <div className="cg-home">
    <MapView className="cg-map-full" mode="live" history={data.history} zones={data.zones} stale={stale} bottomPadding={420} centreSignal={centre} label={latest ? `${t.mum}: ${placeText(t, risk, near)}` : t.waiting} />

    <div className="cg-topbar">
      <button type="button" className="cg-pill" aria-label={t.switchPerson}>
        <Avatar initial={PERSON.initial} colour="#6B3F69" size={36} />{PERSON.name[lang]}<Down size={18} />
      </button>
      <div className="cg-row-8">
        <button type="button" className="cg-round cg-float" aria-label={t.settings} onClick={() => go({ name: 'settings' })}><Gear /></button>
        <div className="cg-float cg-seg-wrap"><LangToggle /></div>
        <button type="button" className="cg-round cg-float cg-bell" aria-label={t.alerts(alerts.length)} onClick={() => go({ name: 'alert', key: alerts[0]?.key ?? null })}>
          <Bell />{alerts.length > 0 && <span className="cg-dot">{alerts.length}</span>}
        </button>
      </div>
    </div>

    <button type="button" className="cg-round cg-float cg-locate" aria-label={t.centre} onClick={() => setCentre((c) => c + 1)}><Locate /></button>

    <section className="cg-sheet" aria-live="polite">
      <div className="cg-grabber" />
      {error && <p role="alert" className="cg-error">{t.apiDown}</p>}
      <div className="cg-sheet-head">
        <div>
          <h1 className="cg-h1">{PERSON.name[lang]}</h1>
          <p className="cg-muted">{PERSON.fullName[lang]}</p>
        </div>
        {chip}
      </div>

      <div className="cg-card cg-place">
        <span className="cg-brand-ico"><Pin /></span>
        <div>
          {!latest ? <p className="cg-strong">{loaded ? t.waiting : '…'}</p> : <>
            <p className="cg-strong">{placeText(t, risk, near)}</p>
            {stale ? <p className="cg-muted cg-b">{t.updatedStale(age)}</p> : <p className="cg-muted">{t.updated(age, Math.round(latest.accuracy_m))}</p>}
          </>}
        </div>
      </div>

      <CallMumButton sub />

      <div className="cg-grid-2">
        {latest ? <a className="cg-btn cg-btn-outline" href={directionsUrl(latest)} target="_blank" rel="noopener noreferrer"><Nav size={20} />{t.directions}</a>
          : <button type="button" className="cg-btn cg-btn-outline" disabled><Nav size={20} />{t.directions}</button>}
        <button type="button" className="cg-btn cg-btn-outline" onClick={() => go({ name: 'history' })}><Clock size={20} />{t.history}</button>
      </div>

      <div className="cg-foot">
        <div className="cg-row-8">
          <span className="cg-stack">
            <Avatar initial={t.you} colour="#2B211C" size={30} />
            {CARE_CIRCLE.map((c) => <Avatar key={c.id} initial={c.initial} colour={c.colour} size={30} />)}
          </span>
          <span className="cg-small cg-muted">{following}</span>
        </div>
        <button type="button" className="cg-link" onClick={() => go({ name: 'share' })}>{t.share}</button>
      </div>
      <p className="cg-tiny">{t.demo}</p>
    </section>
  </div>;
}
