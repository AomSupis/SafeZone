'use client';
import { useEffect, useState, type ReactNode } from 'react';
import MapView from './MapView';
import { Bell, Check, Clock, Heart, Nav, NoSignal, Route, Users, Warn } from './Icons';
import { Badge, BackBar, CallMumButton } from './ui';
import { useApp } from './context';
import { placeText } from './Home';
import { CAREGIVER_NAME, CARE_CIRCLE, COMPANIONS, ESCALATION, telHref } from '../../lib/caregiver/config';
import { ageSeconds, clockTime, directionsUrl, mapZones, nearbyPlace, routeSteps, type UiAlert } from '../../lib/caregiver/data';
import { companionPhone, fmtTime, type Outing } from '../../lib/caregiver/outings';
import type { Incident, IncidentStep } from '../../lib/api';

/** The alert ladder for one zone exit: mock LINE → mock phone call if nobody replies → Found closes it for everyone. */
function Ladder({ incident }: { incident: Incident }) {
  const { t, lang, markFound } = useApp();
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');
  const label = (s: IncidentStep) => (s.kind === 'line' ? t.ladderLine : s.kind === 'call' ? t.ladderCall : s.kind === 'reply' ? t.ladderReply(s.by ?? '') : s.kind === 'health' ? (s.note || t.ladderHealth) : s.kind === 'care_help' ? (s.note || t.ladderCareHelp) : s.kind === 'fall' ? t.ladderFall : s.kind === 'zone_exit' ? (s.note || t.ladderZoneExit) : t.ladderFound(s.by ?? ''));
  async function found() {
    setState('saving');
    try { await markFound(incident.id, CAREGIVER_NAME[lang]); setState('idle'); } catch { setState('failed'); }
  }
  return <section className="cg-card cg-card-pad" aria-label={t.ladderTitle}>
    <h2 className="cg-h3">{t.ladderTitle}</h2>
    <ol className="cg-small">
      {incident.steps.map((s, i) => <li key={i}>
        <strong>{clockTime(s.at, lang)}</strong> {label(s)}{s.delivery === 'mock' ? ` · ${t.ladderMock}` : ''}
        {s.deliveries.length > 0 && <span className="cg-muted"> ({s.deliveries.map((d) => `${d.recipient_name}: ${d.status === 'mock_recorded' ? t.ladderMock : d.status}`).join(', ')})</span>}
      </li>)}
      {incident.call_due_at && <li className="cg-muted">{t.ladderCallDue(clockTime(incident.call_due_at, lang))}</li>}
    </ol>
    {incident.allowed_actions.includes('found') ? <>
      {state === 'failed' && <p role="alert" className="cg-error">{t.ladderFoundFail}</p>}
      <button type="button" className="cg-btn cg-btn-dark cg-btn-xl" disabled={state === 'saving'} onClick={() => void found()}>{state === 'saving' ? t.acking : t.ladderFoundBtn}</button>
    </> : <div className="cg-done"><Check size={22} /><span><strong>{t.ladderClosed}</strong></span></div>}
  </section>;
}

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
  // The incident this exit opened, or the open one it joined (one ladder per outing of the zone).
  const incident = data.incidents.find((i) => i.alert_id === api.id) ?? data.incidents.find((i) => i.status === 'open');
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
      {incident && <Ladder incident={incident} />}
      <div className="cg-bottom">
        {api.acknowledged_at ? <div className="cg-done"><Check size={22} /><span><strong>{t.ackedHead}</strong> {t.ackedBody}</span></div> : <>
          {incident ? <p className="cg-small cg-muted">{t.ladderPlan(incident.call_after_s)}</p> : <Plan kind="zone" />}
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

/** Rings the person who is with Mum, using the Care team or emergency contacts. */
function CallCompanion({ outing }: { outing: Outing }) {
  const { t, data } = useApp();
  const people = [...[...CARE_CIRCLE, ...COMPANIONS].flatMap((c) => [{ name: c.name.en, phone: c.phone }, { name: c.name.th, phone: c.phone }]), ...data.contacts];
  const phone = companionPhone(outing.companion_name, people);
  const href = phone ? telHref(phone) : null;
  return <a className="cg-btn cg-btn-primary cg-btn-xl" href={href ?? undefined} role={href ? undefined : 'button'} aria-disabled={!href} tabIndex={0}>{t.callName(outing.companion_name)}</a>;
}

function OutingMap({ label }: { label: string }) {
  const { t, data, now } = useApp();
  const latest = data.latest;
  return <div className="cg-card cg-card-flush">
    <MapView className="cg-map-mini" mode="mini" stale={false} history={data.history.slice(-60)} zones={mapZones(data)} label={label} />
    <div className="cg-card-pad">
      <span className="cg-muted cg-small">{t.zoneNow}</span>
      <strong className="cg-strong">{placeText(t, data.risk, nearbyPlace(data.latest, data.places))}</strong>
      {latest && <span className="cg-muted cg-small">{t.updated(t.ago(ageSeconds(latest.timestamp, now)), Math.round(latest.accuracy_m))}</span>}
    </div>
  </div>;
}

function HelpAlert({ alert }: { alert: UiAlert }) {
  const { t, lang, dismiss, back, go } = useApp();
  const o = alert.outing!;
  return <>
    <Header tone="urgent" icon={<Warn size={32} />} badge={t.urgent} title={o.help === 'cannot_see' ? t.lostTitle(o.companion_name) : t.helpTitle(o.companion_name)} sub={t.helpWhen(fmtTime(alert.since, lang, o.tz))} />
    <div className="cg-body">
      <OutingMap label={o.title} />
      <p className="cg-p">{t.helpBody}</p>
      <div className="cg-bottom">
        <CallCompanion outing={o} />
        <div className="cg-grid-2">
          <CallMumButton variant="compact" />
          <button type="button" className="cg-btn cg-btn-outline" onClick={() => go({ name: 'share' })}><Users size={18} />{t.tellFamily}</button>
        </div>
        <button type="button" className="cg-btn cg-btn-text" onClick={() => { dismiss(alert.key); back(); }}>{t.helpHandled}</button>
      </div>
    </div>
  </>;
}

function LateAlert({ alert }: { alert: UiAlert }) {
  const { t, lang, dismiss, back, outingEvent } = useApp();
  const o = alert.outing!;
  return <>
    <Header tone="heads" icon={<Route size={32} />} badge={t.heads} title={t.lateTitle} sub={t.lateWhen(o.companion_name, fmtTime(alert.since, lang, o.tz))} />
    <div className="cg-body">
      <OutingMap label={o.title} />
      <p className="cg-p">{t.lateBody}</p>
      <div className="cg-bottom">
        <CallCompanion outing={o} />
        <div className="cg-grid-2">
          <CallMumButton variant="compact" />
          <button type="button" className="cg-btn cg-btn-outline" onClick={() => { void outingEvent(o.id, 'ended').then(back); }}>{t.endOuting}</button>
        </div>
        <button type="button" className="cg-btn cg-btn-text" onClick={() => { dismiss(alert.key); back(); }}>{t.knowWhere}</button>
      </div>
    </div>
  </>;
}

function OverdueAlert({ alert }: { alert: UiAlert }) {
  const { t, lang, now, back, outingEvent } = useApp();
  const o = alert.outing!;
  const clock = (iso: string) => fmtTime(iso, lang, o.tz);
  return <>
    <Header tone="heads" icon={<Clock size={32} />} badge={t.heads} title={t.overTitle} sub={t.overWhen(clock(o.end), clock(new Date(now).toISOString()))} />
    <div className="cg-body">
      <OutingMap label={o.title} />
      <p className="cg-p"><strong>{t.overLead}</strong> {t.overBody(clock(o.closes_at))}</p>
      <div className="cg-bottom">
        <p className="cg-small cg-muted">{t.overTold}</p>
        <CallCompanion outing={o} />
        <div className="cg-grid-2">
          <CallMumButton variant="compact" />
          <button type="button" className="cg-btn cg-btn-outline" onClick={() => void outingEvent(o.id, 'extended', 30)}>{t.extend(30)}</button>
        </div>
        <button type="button" className="cg-btn cg-btn-text" onClick={() => { void outingEvent(o.id, 'ended').then(back); }}>{t.endOuting}</button>
      </div>
    </div>
  </>;
}

function CheckinAlert({ alert }: { alert: UiAlert }) {
  const { t, lang, now, dismiss, back, go } = useApp();
  const o = alert.outing!;
  return <>
    <Header tone="check" icon={<Clock size={32} />} badge={t.check} title={t.missTitle(o.companion_name)} sub={t.missWhen(fmtTime(alert.since, lang, o.tz), Math.max(1, Math.round((now - new Date(alert.since).getTime()) / 60000)))} />
    <div className="cg-body">
      <OutingMap label={o.title} />
      <p className="cg-p">{t.missBody}</p>
      <div className="cg-bottom">
        <CallCompanion outing={o} />
        <div className="cg-grid-2">
          <CallMumButton variant="compact" />
          <button type="button" className="cg-btn cg-btn-outline" onClick={() => go({ name: 'share' })}><Users size={18} />{t.tellFamily}</button>
        </div>
        <button type="button" className="cg-btn cg-btn-text" onClick={() => { dismiss(alert.key); back(); }}>{t.missKnow(o.companion_name)}</button>
      </div>
    </div>
  </>;
}


/** The heart-rate alert, and the care-companion help and (simulated) fall alerts, which have the same shape (a LINE wave, then the ladder). */
function HealthAlert({ alert, careHelp = false, fall = false }: { alert: UiAlert; careHelp?: boolean; fall?: boolean }) {
  const { t, lang, data, now, acknowledge } = useApp();
  const api = data.alerts.find((a) => a.id === alert.apiAlert?.id) ?? alert.apiAlert ?? null;
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');
  // An attached help row may have no alert of its own (the location already carried the zone or HR alert).
  const at = api?.timestamp ?? alert.since;
  const incident = (api && data.incidents.find((i) => i.alert_id === api.id))
    ?? data.incidents.find((i) => i.status === 'open' && i.steps.some((s) => s.kind === 'care_help'))
    ?? data.incidents.find((i) => i.status === 'open');
  async function ack() {
    if (!api) return;
    setState('saving');
    try { await acknowledge(api.id); setState('idle'); } catch { setState('failed'); }
  }
  return <>
    <Header tone="urgent" icon={careHelp || fall ? <Bell size={32} /> : <Heart size={32} />} badge={t.urgent} title={fall ? t.fallTitle : careHelp ? t.careHelpTitle : t.healthTitle}
      sub={(fall ? t.fallWhen : careHelp ? t.careHelpWhen : t.healthWhen)(clockTime(at, lang), t.ago(ageSeconds(at, now)))} />
    <div className="cg-body">
      {api?.message && !fall && <p className="cg-p">{api.message}</p>}
      <p className="cg-small cg-muted">{fall ? t.fallWhy : careHelp ? t.careHelpWhy : t.healthWhy}</p>
      <div className="cg-grid-2">
        <CallMumButton variant="compact" />
      </div>
      {incident && <Ladder incident={incident} />}
      <div className="cg-bottom">
        {api?.acknowledged_at ? <div className="cg-done"><Check size={22} /><span><strong>{t.ackedHead}</strong> {t.ackedBody}</span></div> : api ? <>
          {incident ? <p className="cg-small cg-muted">{t.ladderPlan(incident.call_after_s)}</p> : null}
          {state === 'failed' && <p role="alert" className="cg-error">{t.ackFail}</p>}
          <button type="button" className="cg-btn cg-btn-dark cg-btn-xl" disabled={state === 'saving'} onClick={() => void ack()}>{state === 'saving' ? t.acking : t.ack}</button>
        </> : incident ? <p className="cg-small cg-muted">{t.ladderPlan(incident.call_after_s)}</p> : null}
      </div>
    </div>
  </>;
}

export function AlertScreen({ alertKey }: { alertKey: string | null }) {
  const { t, alerts, data, loaded } = useApp();
  // With no key (a plain /alerts link), show the top alert.
  const pick = (key: string | null | undefined) => (key ? alerts.find((a) => a.key === key) : alerts[0]) ?? null;
  // Keep showing an acknowledged zone alert so the caregiver sees the confirmation. Pinned once the data has loaded,
  // so a deep link or refresh opened before the first poll still pins it; after that the screen stays on that alert.
  const [pinned, setPinned] = useState(() => pick(alertKey));
  const live = pick(alertKey ?? pinned?.key);
  useEffect(() => { if (!pinned && live) setPinned(live); }, [pinned, live]);
  const alert = live ?? ((pinned?.kind === 'zone' || pinned?.kind === 'health' || pinned?.kind === 'carehelp' || pinned?.kind === 'fall') && (!pinned.apiAlert || data.alerts.some((a) => a.id === pinned.apiAlert?.id)) ? pinned : null);
  if (!loaded) return <div className="cg-page"><BackBar label={t.backToMap} /></div>;
  if (!alert) return <div className="cg-page"><BackBar label={t.backToMap} /><p className="cg-p cg-empty">{t.noAlerts}</p></div>;
  return <div className="cg-page cg-page-flush">
    {alert.kind === 'zone' && <ZoneAlert alert={alert} />}
    {alert.kind === 'health' && <HealthAlert alert={alert} />}
    {alert.kind === 'carehelp' && <HealthAlert alert={alert} careHelp />}
    {alert.kind === 'fall' && <HealthAlert alert={alert} fall />}
    {alert.kind === 'route' && <RouteAlert alert={alert} />}
    {alert.kind === 'signal' && <SignalAlert alert={alert} />}
    {alert.kind === 'help' && <HelpAlert alert={alert} />}
    {alert.kind === 'late' && <LateAlert alert={alert} />}
    {alert.kind === 'overdue' && <OverdueAlert alert={alert} />}
    {alert.kind === 'checkin' && <CheckinAlert alert={alert} />}
  </div>;
}
