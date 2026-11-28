'use client';
import { useState } from 'react';
import MapView from './MapView';
import { Bell, Calendar, Chevron, Down, Locate, Nav, NoSignal, Pin, Shield, Warn } from './Icons';
import { Avatar, CallMumButton } from './ui';
import { useApp } from './context';
import { CARE_CIRCLE, PERSON } from '../../lib/caregiver/config';
import { ageSeconds, directionsUrl, edgeDistance, isStale, mapZones, nearbyPlace, primaryZone } from '../../lib/caregiver/data';
import { homeBanner } from '../../lib/caregiver/home-banner';
import { currentOuting, fmtDay, fmtTime, upcomingOutings, type Outing } from '../../lib/caregiver/outings';
import type { Dict } from '../../lib/caregiver/i18n';
import type { Place, Risk } from '../../lib/caregiver/data';
import MapControlsSheet, { type SheetMetrics } from './MapControlsSheet';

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

/** One Home entry for the current or next outing, including when no plans exist yet. */
function OutingsEntry({ current }: { current: Outing | null }) {
  const { t, lang, data, go } = useApp();
  const next = current ?? upcomingOutings(data.outings)[0];
  const summary = next
    ? [next.title, !current ? fmtDay(next.start, lang, next.tz) : '', `${fmtTime(next.start, lang, next.tz)}–${fmtTime(next.end, lang, next.tz)}`].filter(Boolean).join(' · ')
    : t.planOuting;
  return <button type="button" className="cg-home-outings" onClick={() => go({ name: 'outings' })}>
    <span className="cg-home-outings-icon" aria-hidden="true"><Calendar size={22} /></span>
    <span className="cg-option-text"><strong>{t.outings}</strong><span>{summary}</span></span>
    <Chevron size={18} aria-hidden="true" />
  </button>;
}

export default function Home() {
  const { t, lang, data, error, loaded, now, alerts, go } = useApp();
  const banner = homeBanner(t, alerts);
  const [centre, setCentre] = useState(0);
  const [sheetMetrics, setSheetMetrics] = useState<SheetMetrics>({ visible: 420, container: 800 });
  const { latest, risk } = data;
  const stale = isStale(latest, now);
  const zone = primaryZone(risk);
  const near = nearbyPlace(latest, data.places);
  const outing = currentOuting(data.outings);
  const age = latest ? t.ago(ageSeconds(latest.timestamp, now)) : '';
  const names = [t.you, ...CARE_CIRCLE.map((c) => c.name[lang])];
  const following = t.following(names.length > 2 ? `${names.slice(0, -1).join(', ')}${t.and}${names.at(-1)}` : names.join(t.and));

  let chip = null;
  if (outing && !(latest && stale) && (risk?.geofence_state !== 'outside' || risk?.paused)) chip = <span className="cg-chip cg-chip-plum"><Calendar size={16} />{outing.phase === 'travelling' ? t.onWay : t.onOuting}</span>;
  else if (latest && stale) chip = <span className="cg-chip cg-chip-grey"><NoSignal size={16} />{t.mayBeOld}</span>;
  else if (risk?.geofence_state === 'inside' && zone) chip = <span className="cg-chip cg-chip-green"><Shield size={16} />{t.inZone(zone.name)}</span>;
  else if (risk?.geofence_state === 'outside') chip = <span className="cg-chip cg-chip-red"><Warn size={16} />{t.outside}</span>;
  else if (risk?.geofence_state === 'uncertain') chip = <span className="cg-chip cg-chip-grey">{t.nearEdge}</span>;
  else if (risk?.geofence_state === 'unconfigured') chip = <span className="cg-chip cg-chip-grey">{t.noZone}</span>;

  return <div className="cg-home cg-home-map">
    <MapView className="cg-map-full" mode="live" history={data.history} zones={mapZones(data)} stale={stale} bottomPadding={sheetMetrics.visible} centreSignal={centre} label={latest ? `${t.mum}: ${placeText(t, risk, near)}` : t.waiting} />

    <div className="cg-topbar">
      <button type="button" className="cg-pill" aria-label={t.switchPerson}>
        <Avatar initial={PERSON.initial} colour="#6B3F69" size={36} />{PERSON.name[lang]}<Down size={18} />
      </button>
      <div className="cg-row-8">
        <button type="button" className="cg-round cg-float cg-bell" aria-label={t.alerts(alerts.length)} onClick={() => go({ name: 'alert', key: alerts[0]?.key ?? null })}>
          <Bell />{alerts.length > 0 && <span className="cg-dot">{alerts.length}</span>}
        </button>
      </div>
    </div>

    <button type="button" className="cg-round cg-float cg-locate" aria-label={t.centre} hidden={sheetMetrics.container - sheetMetrics.visible < 140} style={{ bottom: sheetMetrics.visible + 14 }} onClick={() => setCentre((c) => c + 1)}><Locate /></button>

    <MapControlsSheet label={t.mapControls} expandLabel={t.expandMapControls} collapseLabel={t.collapseMapControls} hint={t.dragMapControls} onMetrics={setSheetMetrics}>
      {error && <p role="alert" className="cg-error">{t.apiDown}</p>}
      <div className="cg-sheet-head">
        <div>
          <h1 className="cg-h1">{PERSON.name[lang]}</h1>
        </div>
        {chip}
      </div>

      {banner && <button type="button" className="cg-home-banner" aria-label={t.bannerLabel(banner.title)} onClick={() => go({ name: 'alert', key: banner.key })}>
        <Warn size={24} />
        <span className="cg-option-text"><strong>{banner.title}</strong><span>{banner.more > 0 ? `${t.bannerOpen} · ${t.bannerMore(banner.more)}` : t.bannerOpen}</span></span>
        <Chevron size={20} />
      </button>}

      <div className="cg-card cg-place">
        <span className="cg-brand-ico"><Pin /></span>
        <div>
          {!latest ? <p className="cg-strong">{loaded ? t.waiting : '…'}</p> : <>
            <p className="cg-strong">{placeText(t, risk, near)}</p>
            {stale ? <p className="cg-muted cg-b">{t.updatedStale(age)}</p> : <p className="cg-muted">{t.updated(age, Math.round(latest.accuracy_m))}</p>}
          </>}
        </div>
      </div>

      <div className="cg-home-actions">
        {latest ? <a className="cg-btn cg-btn-primary cg-btn-xl" href={directionsUrl(latest)} target="_blank" rel="noopener noreferrer"><Nav size={24} />{t.go}</a>
          : <button type="button" className="cg-btn cg-btn-primary cg-btn-xl" disabled><Nav size={24} />{t.go}</button>}
        <CallMumButton label={t.callHer} />
      </div>

      <OutingsEntry current={outing} />

      <div className="cg-foot">
        <div className="cg-row-8">
          <span className="cg-stack">
            <Avatar initial={t.you} colour="#2B211C" size={30} />
            {CARE_CIRCLE.map((c) => <Avatar key={c.id} initial={c.initial} colour={c.colour} size={30} />)}
          </span>
          <span className="cg-small cg-muted">{following}</span>
        </div>
      </div>
      <p className="cg-tiny">{t.demo}</p>
    </MapControlsSheet>
  </div>;
}
