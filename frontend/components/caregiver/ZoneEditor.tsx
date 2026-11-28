'use client';
import { useMemo, useState } from 'react';
import EditMap, { type Draft } from './EditMap';
import { BackBar } from './ui';
import { Pin, Plus } from './Icons';
import { useApp } from './context';
import { localise } from '../../lib/caregiver/patient';
import type { Coordinate } from '../../lib/simulator';
import { USUAL_ROUTE } from '../../lib/caregiver/patient';
import { zoneCentre, type Zone } from '../../lib/caregiver/data';

const MIN_R = 100, MAX_R = 800;

function toDraft(z: Zone): Draft {
  return z.shape === 'polygon'
    ? { kind: 'polygon', points: z.points.map(([lat, lng]) => [lng, lat] as Coordinate) }
    : { kind: 'circle', centre: [z.longitude, z.latitude], radius: Math.round(z.radius_m) };
}

function toZone(name: string, d: Draft): Zone {
  return d.kind === 'polygon'
    ? { shape: 'polygon', name, points: d.points.map(([lng, lat]) => [lat, lng] as [number, number]) }
    : { shape: 'circle', name, latitude: d.centre[1], longitude: d.centre[0], radius_m: d.radius };
}

export default function ZoneEditor() {
  const { t, lang, data, saveZones, go } = useApp();
  const home = data.places.find((p) => p.kind === 'home');
  const homeCentre: Coordinate = home ? [home.longitude, home.latitude]
    : data.zones[0] ? zoneCentre(data.zones[0])
    : data.latest ? [data.latest.longitude, data.latest.latitude] : USUAL_ROUTE[0];

  const [zones, setZones] = useState<Zone[]>(() => data.zones);
  const [index, setIndex] = useState(0);
  const [name, setName] = useState(() => data.zones[0]?.name ?? t.zNewName(1));
  const [draft, setDraft] = useState<Draft>(() => (data.zones[0] ? toDraft(data.zones[0]) : { kind: 'circle', centre: homeCentre, radius: 300 }));
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const isNew = index >= zones.length;

  const select = (i: number, list: Zone[] = zones) => {
    setIndex(i);
    const z = list[i];
    setName(z ? z.name : t.zNewName(i + 1));
    setDraft(z ? toDraft(z) : { kind: 'circle', centre: homeCentre, radius: 300 });
    setStatus('idle');
  };
  const edit = (d: Draft) => { setDraft(d); setStatus('idle'); };

  const setShape = (kind: 'circle' | 'polygon') => {
    if (kind === draft.kind) return;
    const centre = draft.kind === 'circle' ? draft.centre
      : draft.points.length ? [draft.points.reduce((s, p) => s + p[0], 0) / draft.points.length, draft.points.reduce((s, p) => s + p[1], 0) / draft.points.length] as Coordinate
      : homeCentre;
    edit(kind === 'circle' ? { kind: 'circle', centre, radius: 300 } : { kind: 'polygon', points: [] });
  };

  const onTap = (p: Coordinate) => {
    if (draft.kind === 'circle') edit({ ...draft, centre: p });
    else if (draft.points.length < 100) edit({ kind: 'polygon', points: [...draft.points, p] });
  };

  const ready = name.trim().length > 0 && (draft.kind === 'circle' || draft.points.length >= 3);
  async function persist(next: Zone[], nextIndex: number): Promise<boolean> {
    setStatus('saving');
    try {
      await saveZones(next);
      setZones(next);
      setIndex(nextIndex);
      setStatus('saved');
      return true;
    } catch { setStatus('failed'); return false; }
  }
  const save = () => {
    const zone = toZone(name.trim(), draft);
    const next = isNew ? [...zones, zone] : zones.map((z, i) => (i === index ? zone : z));
    void persist(next, isNew ? next.length - 1 : index);
  };
  const remove = () => {
    if (isNew) { select(Math.max(0, zones.length - 1)); return; }
    const next = zones.filter((_, i) => i !== index);
    void persist(next, 0).then((ok) => { if (ok) select(0, next); });
  };

  const others = useMemo(() => zones.filter((_, i) => i !== index), [zones, index]);
  const chips = isNew ? [...zones.map((z) => z.name), name || t.zNewName(index + 1)] : zones.map((z) => z.name);

  return <div className="cg-page cg-page-flush">
    <div className="cg-editor-map">
      <EditMap className="cg-map-fill" centre={draft.kind === 'circle' ? draft.centre : homeCentre} otherZones={others} draft={draft} places={data.places} onTap={onTap} label={t.zMapLabel} />
      <div className="cg-over-bar cg-row-8"><BackBar label={t.backToSettings} /><span className="cg-float-title">{t.zTitle}</span></div>
      {draft.kind === 'polygon' && <p className="cg-map-hint">{t.zDrawHint}</p>}
    </div>
    <section className="cg-sheet cg-sheet-static">
      <div className="cg-chip-row">
        {chips.map((label, i) => <button key={i} type="button" className="cg-zone-chip" aria-pressed={i === index} onClick={() => select(i)}>{localise(label, lang)}</button>)}
        {!isNew && zones.length < 20 && <button type="button" className="cg-zone-chip is-add" onClick={() => select(zones.length)}><Plus size={16} />{t.zAdd}</button>}
      </div>

      <div className="cg-field">
        <label htmlFor="zone-name">{t.zName}</label>
        <input id="zone-name" type="text" maxLength={80} value={localise(name, lang)} onChange={(e) => { setName(e.target.value); setStatus('idle'); }} />
      </div>

      <div className="cg-seg cg-seg-wide" role="group" aria-label={t.zShape}>
        <button type="button" aria-pressed={draft.kind === 'circle'} onClick={() => setShape('circle')}>{t.zCircle}</button>
        <button type="button" aria-pressed={draft.kind === 'polygon'} onClick={() => setShape('polygon')}>{t.zDraw}</button>
      </div>

      {draft.kind === 'circle' ? <div className="cg-field">
        <div className="cg-spread"><label htmlFor="zone-radius">{t.zSize}</label><strong className="cg-brand-text">{t.zRadius(draft.radius)}</strong></div>
        <input id="zone-radius" type="range" min={MIN_R} max={MAX_R} step={25} value={draft.radius} onChange={(e) => edit({ ...draft, radius: Number(e.target.value) })} />
        <span className="cg-small cg-muted">{t.zSizeHint}</span>
      </div> : <div className="cg-spread">
        <strong>{draft.points.length >= 3 ? t.zPoints(draft.points.length) : t.zNeed(3 - draft.points.length)}</strong>
        <span className="cg-row-8">
          <button type="button" className="cg-btn cg-btn-outline cg-btn-sm cg-btn-tight" disabled={!draft.points.length} onClick={() => edit({ kind: 'polygon', points: draft.points.slice(0, -1) })}>{t.zUndo}</button>
          <button type="button" className="cg-btn cg-btn-outline cg-btn-sm cg-btn-tight" disabled={!draft.points.length} onClick={() => edit({ kind: 'polygon', points: [] })}>{t.zClear}</button>
        </span>
      </div>}

      {status === 'failed' && <p role="alert" className="cg-error">{t.zSaveFail}</p>}
      <div className="cg-grid-2 cg-grid-save">
        <button type="button" className="cg-btn cg-btn-outline cg-btn-sm" onClick={() => go({ name: 'place' })}><Pin size={18} />{t.zLabel}</button>
        <button type="button" className="cg-btn cg-btn-primary" disabled={!ready || status === 'saving'} onClick={save}>
          {status === 'saving' ? t.zSaving : status === 'saved' ? t.zSaved : t.zSave}
        </button>
      </div>
      {(!isNew || zones.length > 0) && <button type="button" className="cg-link cg-link-danger" onClick={remove} disabled={status === 'saving'}>{t.zDelete}</button>}
    </section>
  </div>;
}
