'use client';
import { useState } from 'react';
import MapView from './MapView';
import { Bell, Calendar, Clock, Down, Gear, Heart, Locate, Nav, NoSignal, Pin, Shield, Warn } from './Icons';
import { Avatar, CallMumButton, LangToggle } from './ui';
import { useApp } from './context';
import { CARE_CIRCLE, PERSON } from '../../lib/caregiver/config';
import { ageSeconds, directionsUrl, edgeDistance, isStale, mapZones, nearbyPlace, primaryZone } from '../../lib/caregiver/data';
import { currentOuting, fmtTime, type Outing } from '../../lib/caregiver/outings';
import type { Dict } from '../../lib/caregiver/i18n';
import { HEALTH_DICTS } from '../../lib/caregiver/health';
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

function OutingBlock({ o }: { o: Outing }) {
  const { t, lang, go, askCompanion, outingEvent } = useApp();
  const [ask, setAsk] = useState<'idle' | 'sending' | 'sent' | 'noline' | 'failed'>('idle');
  const name = o.companion_name;
  const words = { ok: t.respOk, need_help: t.respHelp, cannot_see: t.respLost, arrived: t.respArrived };
  const zoneLine = o.travel_active && o.travel_until ? t.outingPaused(fmtTime(o.travel_until, lang, o.tz)) : t.zoneOpenUntil(o.place_name, fmtTime(o.closes_at, lang, o.tz));
  const last = o.last_response ? t.checkLast(name, words[o.last_response.kind], fmtTime(o.last_response.at, lang, o.tz)) : '';
  const next = !o.checkin ? '' : o.checkin.status === 'waiting' ? t.checkNext(fmtTime(o.checkin.due_at, lang, o.tz)) : t.checkDue;
  async function sendAsk() {
    setAsk('sending');
    try { const r = await askCompanion(o.id); setAsk(r.delivered ? 'sent' : 'noline'); } catch { setAsk('failed'); }
  }
  return <div className="cg-outing">
    <button type="button" className="cg-outing-main" onClick={() => go({ name: 'outing', id: o.id })}>
      <strong>{o.title}</strong>
      <span>{fmtTime(o.start, lang, o.tz)}–{fmtTime(o.end, lang, o.tz)} · {t.withName(name)}</span>
      <span>{zoneLine}</span>
    </button>
    {(last || next) && <p className="cg-small cg-muted">{[last, next].filter(Boolean).join(' · ')}</p>}
    <div className="cg-row-8">
      <button type="button" className="cg-link" disabled={ask === 'sending'} onClick={() => void sendAsk()}>{ask === 'sending' ? t.asking : t.askNow(name)}</button>
      <button type="button" className="cg-link" onClick={() => go({ name: 'outing', id: o.id })}>{t.outingDetails}</button>
    </div>
    {o.phase === 'starting' && !o.travel_active && <button type="button" className="cg-link" title={t.setOffSub} onClick={() => { void outingEvent(o.id, 'departed').catch(() => undefined); }}>{t.setOffNow('')}</button>}
    {ask === 'sent' && <p className="cg-small cg-muted" role="status">{t.askSent(name)}</p>}
    {ask === 'noline' && <p className="cg-small cg-muted" role="status">{t.askNoLine(name)}</p>}
    {ask === 'failed' && <p className="cg-error" role="alert">{t.askFail}</p>}
  </div>;
}

export default function Home() {
  const { t, lang, data, error, loaded, now, alerts, go } = useApp();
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
        <button type="button" className="cg-round cg-float" aria-label={t.settings} onClick={() => go({ name: 'settings' })}><Gear /></button>
        <div className="cg-float cg-seg-wrap"><LangToggle /></div>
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

      <div className="cg-card cg-place">
        <span className="cg-brand-ico"><Pin /></span>
        <div>
          {!latest ? <p className="cg-strong">{loaded ? t.waiting : '…'}</p> : <>
            <p className="cg-strong">{placeText(t, risk, near)}</p>
            {stale ? <p className="cg-muted cg-b">{t.updatedStale(age)}</p> : <p className="cg-muted">{t.updated(age, Math.round(latest.accuracy_m))}</p>}
          </>}
        </div>
      </div>

      {outing && <OutingBlock o={outing} />}

      <CallMumButton sub />
      <button type="button" className="cg-btn cg-btn-outline cg-checkin-home" onClick={() => go({ name: 'checkins' })}><Calendar size={20}/>{lang === 'th' ? 'เช็กอิน' : 'Check-in'}</button>
      <button type="button" className="cg-btn cg-btn-outline cg-checkin-home" onClick={() => go({ name: 'care-reports' })}><Shield size={20}/>{lang === 'th' ? 'ประวัติการสนทนา' : 'Conversation history'}</button>

      <div className="hz-home-grid">
        {latest ? <a className="cg-btn cg-btn-outline" href={directionsUrl(latest)} target="_blank" rel="noopener noreferrer"><Nav size={20} />{t.directions}</a>
          : <button type="button" className="cg-btn cg-btn-outline" disabled><Nav size={20} />{t.directions}</button>}
        <button type="button" className="cg-btn cg-btn-outline" onClick={() => go({ name: 'history' })}><Clock size={20} />{t.history}</button>
        <button type="button" className="cg-btn cg-btn-outline" onClick={() => go({ name: 'health' })}><Heart size={20} />{HEALTH_DICTS[lang].open}</button>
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
    </MapControlsSheet>
  </div>;
}
