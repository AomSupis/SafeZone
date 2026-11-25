'use client';
import { useState, type ReactNode } from 'react';
import MapView from './MapView';
import { Check, Nav, NoSignal, Route, Users, Warn } from './Icons';
import { Badge, BackBar, CallMumButton } from './ui';
import { useApp } from './context';
import { placeText } from './Home';
import { ESCALATION } from '../../lib/caregiver/config';
import { ageSeconds, clockTime, directionsUrl, nearbyPlace, routeSteps, type UiAlert } from '../../lib/caregiver/data';

function Plan({ kind }: { kind: UiAlert['kind'] }) {
  const { t, lang } = useApp();
  const plan = ESCALATION.find((e) => e.kind === kind);
  if (!plan) return null;
  return <p className="cg-small cg-muted">{t.plan(plan.steps.map((s) => `${s.who[lang]} (${s.when[lang]})`).join(' → '))}</p>;
}

function Header({ tone, icon, badge, title, sub }: { tone: 'urgent' | 'heads' | 'check'; icon: ReactNode; badge: string; title: string; sub: string }) {
  const { t } = useApp();
  return <div className={`cg-alert-head cg-tone-${tone}`}>
    <div className="cg-alert-bar"><BackBar label={t.backToMap} /><Badge tone={tone}>{badge}</Badge></div>
    <div className="cg-alert-title">{icon}<div><h1>{title}</h1><p>{sub}</p></div></div>
  </div>;
}

function ZoneAlert({ alert }: { alert: UiAlert }) {
  const { t, lang, data, now, acknowledge, go } = useApp();
  const api = data.alerts.find((a) => a.id === alert.apiAlert?.id) ?? alert.apiAlert!;
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');
  const latest = data.latest;
  const backInside = data.risk?.geofence_state === 'inside';
  async function ack() {
    setState('saving');
    try { await acknowledge(api.id); setState('idle'); } catch { setState('failed'); }
  }
  return <>
    <Header tone="urgent" icon={<Warn size={32} />} badge={t.urgent} title={t.zoneTitle} sub={t.zoneWhen(clockTime(api.timestamp, lang), t.ago(ageSeconds(api.timestamp, now)))} />
    <div className="cg-body">
      <div className="cg-card cg-card-flush">
        <MapView className="cg-map-mini" mode="mini" history={data.history.slice(-60)} zones={data.zones} label={placeText(t, data.risk, nearbyPlace(data.latest, data.places))} />
        <div className="cg-card-pad">
          <span className="cg-muted cg-small">{t.zoneNow}</span>
          <strong className="cg-strong">{placeText(t, data.risk, nearbyPlace(data.latest, data.places))}</strong>
          {latest && <span className="cg-muted cg-small">{t.updated(t.ago(ageSeconds(latest.timestamp, now)), Math.round(latest.accuracy_m))}</span>}
        </div>
      </div>
      <p className="cg-p">{backInside ? t.zoneBack : t.zoneWhy}</p>
      <h2 className="cg-h3">{t.whatNext}</h2>
      <div className="cg-grid-2">
        <CallMumButton variant="compact" />
        {latest && <a className="cg-btn cg-btn-outline" href={directionsUrl(latest)} target="_blank" rel="noopener noreferrer"><Nav size={20} />{t.go}</a>}
      </div>
      <button type="button" className="cg-link" onClick={() => go({ name: 'share' })}>{t.cantReach}</button>
      <div className="cg-bottom">
        {api.acknowledged_at ? <div className="cg-done"><Check size={22} /><span><strong>{t.ackedHead}</strong> {t.ackedBody}</span></div> : <>
          <Plan kind="zone" />
          {state === 'failed' && <p role="alert" className="cg-error">{t.ackFail}</p>}
          <button type="button" className="cg-btn cg-btn-dark cg-btn-xl" disabled={state === 'saving'} onClick={() => void ack()}>{state === 'saving' ? t.acking : t.ack}</button>
        </>}
      </div>
    </div>
  </>;
}

function RouteAlert({ alert }: { alert: UiAlert }) {
  const { t, lang, data, now, dismiss, back } = useApp();
  const latest = data.latest;
  return <>
    <Header tone="heads" icon={<Route size={32} />} badge={t.heads} title={t.routeTitle} sub={t.routeWhen(clockTime(alert.since, lang))} />
    <div className="cg-body">
      <div className="cg-card cg-card-flush">
        <MapView className="cg-map-mini" mode="history" history={data.history.slice(-120)} zones={data.zones} risks={data.risks} steps={routeSteps(data.history.slice(-120))} showUsualRoute label={t.routeTitle} />
        <div className="cg-legend cg-card-pad">
          <span><i style={{ background: '#6B3F69', opacity: 0.3, height: 6 }} />{t.lgUsual}</span>
          <span><i style={{ background: '#1D4ED8' }} />{t.lgDetour}</span>
        </div>
      </div>
      <dl className="cg-grid-2">
        <div className="cg-card cg-stat"><dt>{t.routeOff}</dt><dd>{t.routeOffVal(Math.round(alert.distanceM ?? 0))}</dd></div>
        <div className="cg-card cg-stat"><dt>{t.routeUpd}</dt><dd>{latest ? t.ago(ageSeconds(latest.timestamp, now)) : '—'}</dd></div>
      </dl>
      <p className="cg-p">{t.routeBody}</p>
      <div className="cg-bottom">
        <Plan kind="route" />
        <div className="cg-grid-2">
          <CallMumButton variant="compact" />
          <button type="button" className="cg-btn cg-btn-outline" onClick={back}>{t.watch}</button>
        </div>
        <button type="button" className="cg-btn cg-btn-dark" onClick={() => { dismiss(alert.key); back(); }}>{t.routeFine}</button>
      </div>
    </div>
  </>;
}

function SignalAlert({ alert }: { alert: UiAlert }) {
  const { t, lang, data, now, dismiss, back, go } = useApp();
  const latest = data.latest;
  return <>
    <Header tone="check" icon={<NoSignal size={32} />} badge={t.check} title={t.signalTitle} sub={t.signalWhen(t.ago(ageSeconds(alert.since, now)))} />
    <div className="cg-body">
      <div className="cg-card cg-card-flush">
        <MapView className="cg-map-mini" mode="mini" stale history={data.history.slice(-30)} zones={data.zones} label={t.lastKnown} />
        <div className="cg-card-pad">
          <span className="cg-muted cg-small">{t.lastKnown}</span>
          <strong className="cg-strong">{placeText(t, data.risk, nearbyPlace(data.latest, data.places))}</strong>
          <span className="cg-small cg-b">{clockTime(alert.since, lang)} · {t.ago(ageSeconds(alert.since, now))}</span>
        </div>
      </div>
      {data.risk?.geofence_state === 'inside' && <p className="cg-p"><strong>{t.signalNotLeft}</strong></p>}
      <p className="cg-p">{t.signalReasons}</p>
      <div className="cg-bottom">
        <Plan kind="signal" />
        <CallMumButton />
        <div className="cg-grid-2">
          {latest && <a className="cg-btn cg-btn-outline cg-btn-sm" href={directionsUrl(latest)} target="_blank" rel="noopener noreferrer"><Nav size={18} />{t.goLast}</a>}
          <button type="button" className="cg-btn cg-btn-outline cg-btn-sm" onClick={() => go({ name: 'share' })}><Users size={18} />{t.tellFamily}</button>
        </div>
        <button type="button" className="cg-btn cg-btn-text" onClick={() => { dismiss(alert.key); back(); }}>{t.knowWhere}</button>
      </div>
    </div>
  </>;
}

export function AlertScreen({ alertKey }: { alertKey: string | null }) {
  const { t, alerts, data } = useApp();
  // Keep showing an acknowledged zone alert so the caregiver sees the confirmation.
  const [pinned] = useState(() => alerts.find((a) => a.key === alertKey) ?? null);
  const live = alerts.find((a) => a.key === alertKey);
  const alert = live ?? (pinned?.kind === 'zone' && data.alerts.some((a) => a.id === pinned.apiAlert?.id) ? pinned : null);
  if (!alert) return <div className="cg-page"><BackBar label={t.backToMap} /><p className="cg-p cg-empty">{t.noAlerts}</p></div>;
  return <div className="cg-page cg-page-flush">
    {alert.kind === 'zone' && <ZoneAlert alert={alert} />}
    {alert.kind === 'route' && <RouteAlert alert={alert} />}
    {alert.kind === 'signal' && <SignalAlert alert={alert} />}
  </div>;
}
