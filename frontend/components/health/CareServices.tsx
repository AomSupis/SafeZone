'use client';
// Health > Care services: hospital transport and check-up booking as future integrations ("Coming soon / demo").
import { careRows, CARE_WORDS, type CareLang, type CareServiceId, type CareServicesView } from '../../lib/care-services';
import './care-services.css';

export default function CareServices({ lang, view, note, onPreview }: {
  lang: CareLang; view: CareServicesView | null; note: { id: CareServiceId; ok: boolean } | null; onPreview: (id: CareServiceId) => void;
}) {
  const w = CARE_WORDS[lang];
  return <section className="hz-care" aria-labelledby="hz-care">
    <h2 id="hz-care" className="hz-section-title">{w.title}</h2>
    <p className="cg-small cg-muted">{w.intro}</p>
    <ul className="hz-care-list">
      {careRows(lang, view).map((r) => <li key={r.id} className="cg-card hz-card hz-care-card" data-service={r.id}>
        <span className="hz-care-head"><strong>{r.name}</strong><span className="hz-sample-badge">{r.badge}</span></span>
        <span className="cg-small cg-muted">{r.description}</span>
        <button type="button" className="cg-btn cg-btn-outline cg-btn-sm hz-care-btn" onClick={() => onPreview(r.id)}>{w.tryDemo}</button>
        {note?.id === r.id && <p className="cg-small" role="status">{note.ok ? w.sent : w.offline}</p>}
      </li>)}
    </ul>
  </section>;
}
