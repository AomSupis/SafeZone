'use client';
import { clockSpeed } from '../../lib/caregiver/clock';
import { useMemo } from 'react';
import MapView from './MapView';
import { BackBar } from './ui';
import { useApp } from './context';
import { STALE_AFTER_S } from '../../lib/caregiver/config';
import { clockTime, routeSteps, type Location } from '../../lib/caregiver/data';

type Ev = { at: string; title: string; detail?: string; tone: 'brand' | 'detour' | 'outside' | 'gap' };

export default function History() {
  const { t, lang, data } = useApp();
  const steps = useMemo(() => routeSteps(data.history), [data.history]);

  const events = useMemo(() => {
    const ev: Ev[] = [];
    const h = data.history;
    if (!h.length) return ev;
    ev.push({ at: h[0].timestamp, title: t.evStart, tone: 'brand' });
    const ackByLocation = new Map(data.alerts.map((a) => [a.location_id, a.acknowledged_at]));
    for (const r of data.risks) {
      if (r.crossing === 'exit') {
        const ack = ackByLocation.get(r.location_id);
        ev.push({ at: r.timestamp, title: t.evExit, detail: ack ? t.evAck(clockTime(ack, lang)) : undefined, tone: 'outside' });
      } else if (r.crossing === 'entry') ev.push({ at: r.timestamp, title: t.evEntry, tone: 'brand' });
    }
    let wasActive = false;
    let maxOff = 0;
    let detourAt: Location | null = null;
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      if (s.reading.active) maxOff = Math.max(maxOff, s.reading.distanceM);
      if (s.reading.active && !wasActive) {
        const first = steps.findIndex((x) => x.reading.start === s.reading.start);
        detourAt = steps[Math.max(0, first)].location;
      }
      if (!s.reading.active && wasActive && detourAt) {
        ev.push({ at: detourAt.timestamp, title: t.evDetour, detail: t.evOff(Math.round(maxOff)), tone: 'detour' });
        ev.push({ at: s.location.timestamp, title: t.evRejoin, tone: 'brand' });
        detourAt = null; maxOff = 0;
      }
      wasActive = s.reading.active;
      if (i > 0) {
        const gap = (new Date(s.location.timestamp).getTime() - new Date(steps[i - 1].location.timestamp).getTime()) / 1000;
        if (gap / Math.max(1, clockSpeed()) > STALE_AFTER_S) ev.push({ at: steps[i - 1].location.timestamp, title: t.evGap(Math.max(1, Math.round(gap / 60))), tone: 'gap' });
      }
    }
    if (wasActive && detourAt) ev.push({ at: detourAt.timestamp, title: t.evDetour, detail: t.evOff(Math.round(maxOff)), tone: 'detour' });
    if (h.length > 1) ev.push({ at: h[h.length - 1].timestamp, title: t.evNow, tone: 'brand' });
    return ev.sort((a, b) => a.at.localeCompare(b.at)).slice(-12);
  }, [data, steps, t, lang]);

  const first = data.history[0]?.timestamp;

  return <div className="cg-page cg-page-flush">
    <div className="cg-history-map">
      <MapView className="cg-map-fill" mode="history" history={data.history} zones={data.zones} risks={data.risks} steps={steps} showUsualRoute label={t.walkTitle} />
      <div className="cg-over-bar"><BackBar label={t.backToMap} /></div>
    </div>
    <section className="cg-sheet cg-sheet-static">
      <div className="cg-sheet-head">
        <h1 className="cg-h2">{t.walkTitle}</h1>
        {first && <span className="cg-muted cg-small">{clockTime(first, lang)} –</span>}
      </div>
      <div className="cg-legend">
        <span><i style={{ background: '#6B3F69' }} />{t.lgUsual}</span>
        <span><i style={{ background: '#1D4ED8' }} />{t.lgDetour}</span>
        <span><i style={{ background: '#B42318' }} />{t.lgOutside}</span>
      </div>
      {events.length === 0 ? <p className="cg-muted">{t.noHistory}</p> :
        <ol className="cg-timeline">
          {events.map((e, i) => <li key={`${e.at}-${i}`}>
            <time dateTime={e.at}>{clockTime(e.at, lang)}</time>
            <span className={`cg-tl-dot cg-tl-${e.tone}`} />
            <span className="cg-tl-body"><strong>{e.title}</strong>{e.detail && <span className="cg-muted">{e.detail}</span>}</span>
          </li>)}
        </ol>}
    </section>
  </div>;
}
