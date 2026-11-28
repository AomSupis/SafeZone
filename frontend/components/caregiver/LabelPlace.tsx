'use client';
import { useState } from 'react';
import EditMap from './EditMap';
import { BackBar } from './ui';
import { useApp } from './context';
import type { Coordinate } from '../../lib/simulator';
import { USUAL_ROUTE } from '../../lib/caregiver/patient';
import { zoneCentre, type PlaceKind } from '../../lib/caregiver/data';

const KINDS: PlaceKind[] = ['home', 'family', 'shops', 'health', 'temple', 'park', 'other'];

export default function LabelPlace() {
  const { t, data, savePlaces } = useApp();
  const start: Coordinate = data.latest ? [data.latest.longitude, data.latest.latitude]
    : data.zones[0] ? zoneCentre(data.zones[0]) : USUAL_ROUTE[0];
  const [initial] = useState<Coordinate>(start);
  const [pin, setPin] = useState<Coordinate>(start);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<PlaceKind>('family');
  const [inAlerts, setInAlerts] = useState(true);
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed' | 'noname'>('idle');

  async function save() {
    if (!name.trim()) { setStatus('noname'); return; }
    setStatus('saving');
    try {
      await savePlaces([...data.places, { name: name.trim(), kind, latitude: pin[1], longitude: pin[0], use_in_alerts: inAlerts }]);
      setName('');
      setStatus('idle');
    } catch { setStatus('failed'); }
  }
  async function remove(i: number) {
    setStatus('saving');
    try { await savePlaces(data.places.filter((_, j) => j !== i)); setStatus('idle'); } catch { setStatus('failed'); }
  }

  const shown = name.trim() || t.lpSelected;
  return <div className="cg-page cg-page-flush">
    <div className="cg-editor-map">
      <EditMap className="cg-map-fill" centre={initial} places={data.places} onCentre={setPin} label={t.lpHint} />
      <div className="cg-over-bar cg-row-8"><BackBar /><span className="cg-float-title">{t.lpTitle}</span></div>
      <div className="cg-centre-pin" aria-hidden="true">
        <span className="cg-pin-label">{shown}</span>
        <svg width="40" height="48" viewBox="0 0 24 28"><path d="M12 27s9-8 9-15a9 9 0 0 0-18 0c0 7 9 15 9 15z" fill="#6B3F69" stroke="#fff" strokeWidth="1.6" /><circle cx="12" cy="12" r="3.4" fill="#fff" /></svg>
      </div>
      <p className="cg-map-hint cg-map-hint-bottom">{t.lpHint}</p>
    </div>
    <section className="cg-sheet cg-sheet-static">
      <div className="cg-field">
        <label htmlFor="place-name">{t.lpName}</label>
        <input id="place-name" type="text" maxLength={80} value={name} placeholder={t.lpNamePh} aria-invalid={status === 'noname'} aria-describedby={status === 'noname' ? 'place-name-error' : undefined}
          onChange={(e) => { setName(e.target.value); if (status === 'noname') setStatus('idle'); }} />
        {status === 'noname' && <span id="place-name-error" className="cg-field-error">{t.lpNeedName}</span>}
      </div>
      <div className="cg-chip-row" role="group" aria-label={t.lpType}>
        {KINDS.map((k) => <button key={k} type="button" className="cg-zone-chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{t.lpTypes[k]}</button>)}
      </div>
      <label className="cg-consent">
        <input type="checkbox" checked={inAlerts} onChange={() => setInAlerts((v) => !v)} />
        <span>{name.trim() ? t.lpAlerts(name.trim()) : t.lpAlertsUnnamed}</span>
      </label>
      {status === 'failed' && <p role="alert" className="cg-error">{t.zSaveFail}</p>}
      <button type="button" className="cg-btn cg-btn-primary cg-btn-xl" disabled={status === 'saving'} onClick={() => void save()}>{status === 'saving' ? t.zSaving : t.lpSave}</button>

      <section className="cg-group">
        <h2>{t.lpSaved}</h2>
        {data.places.length === 0 ? <p className="cg-muted cg-small">{t.lpNone}</p> :
          <div className="cg-card cg-card-flush">
            {data.places.map((p, i) => <div key={`${p.name}-${i}`} className="cg-row cg-row-static cg-row-list">
              <span className="cg-option-text"><strong>{p.name}</strong><span>{t.lpTypes[p.kind]}</span></span>
              <button type="button" className="cg-link cg-link-danger" aria-label={t.lpRemove(p.name)} disabled={status === 'saving'} onClick={() => void remove(i)}>×</button>
            </div>)}
          </div>}
      </section>
    </section>
  </div>;
}
