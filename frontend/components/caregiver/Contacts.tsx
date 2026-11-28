'use client';
import { useState } from 'react';
import { BackBar } from './ui';
import { Down, Phone, Plus, ShieldPlain } from './Icons';
import { useApp } from './context';
import { EMERGENCY_NUMBER, telHref } from '../../lib/caregiver/config';
import type { EmergencyContact } from '../../lib/caregiver/data';
import { ApiError } from '../../lib/api';

const PHONE = /^\+?[0-9][0-9 ()-]{2,31}$/;
const COLOURS = ['#5B6B8C', '#6E7F4E', '#7A6F68', '#8A5A44', '#4E6E7F'];

export default function Contacts() {
  const { t, data, saveContacts } = useApp();
  const [list, setList] = useState<EmergencyContact[]>(() => data.contacts);
  const [note, setNote] = useState(() => data.helperNote);
  const [form, setForm] = useState({ name: '', role: '', phone: '', notes: '' });
  const [formError, setFormError] = useState<'' | 'name' | 'phone'>('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'failed' | 'off'>('idle');
  const changed = () => setStatus('idle');

  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = list.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setList(next); changed();
  };
  const add = () => {
    if (!form.name.trim()) { setFormError('name'); return; }
    if (!PHONE.test(form.phone.trim())) { setFormError('phone'); return; }
    setList([...list, { name: form.name.trim(), role: form.role.trim(), phone: form.phone.trim(), notes: form.notes.trim() }]);
    setForm({ name: '', role: '', phone: '', notes: '' });
    setFormError(''); changed();
  };
  async function save() {
    setStatus('saving');
    try { await saveContacts(list, note.trim()); setStatus('saved'); } catch (e) {
      // 404 here means the API keeps contacts switched off (it only serves them with SAFEZONE_DEMO=1).
      setStatus(e instanceof ApiError && e.status === 404 ? 'off' : 'failed');
    }
  }

  const emergency = telHref(EMERGENCY_NUMBER);
  return <div className="cg-page">
    <BackBar title={<h1 className="cg-h2 cg-inline">{t.ecTitle}</h1>} label={t.backToSettings} />
    <p className="cg-small cg-muted">{t.ecIntro}</p>

    {list.length === 0 ? <p className="cg-card cg-muted">{t.ecEmpty}</p> :
      <ol className="cg-contact-list">
        {list.map((c, i) => {
          const href = telHref(c.phone);
          return <li key={`${c.name}-${i}`} className="cg-card cg-contact">
            <span className="cg-order">{i + 1}</span>
            <span className="cg-avatar" style={{ background: COLOURS[i % COLOURS.length], width: 40, height: 40, fontSize: 15 }}>{c.name.slice(0, 1).toUpperCase()}</span>
            <span className="cg-option-text">
              <strong>{c.name}</strong>
              <span>{[c.role, c.phone].filter(Boolean).join(' · ')}</span>
              {c.notes && <span className="cg-brand-text cg-b">{c.notes}</span>}
            </span>
            <span className="cg-arrows">
              <button type="button" aria-label={t.ecUp(c.name)} disabled={i === 0} onClick={() => move(i, -1)}><span className="cg-flip"><Down size={16} /></span></button>
              <button type="button" aria-label={t.ecDown(c.name)} disabled={i === list.length - 1} onClick={() => move(i, 1)}><Down size={16} /></button>
            </span>
            <span className="cg-contact-actions">
              {href && <a className="cg-round cg-round-brand" href={href} aria-label={t.ecCall(c.name)}><Phone size={20} /></a>}
              <button type="button" className="cg-link cg-link-danger" aria-label={t.ecRemove(c.name)} onClick={() => { setList(list.filter((_, j) => j !== i)); changed(); }}>×</button>
            </span>
          </li>;
        })}
      </ol>}

    {list.length < 10 && <details className="cg-card cg-add">
      <summary><Plus size={18} />{t.ecAdd}</summary>
      <div className="cg-add-body">
        <div className="cg-field"><label htmlFor="c-name">{t.ecName}</label>
          <input id="c-name" type="text" maxLength={80} value={form.name} aria-invalid={formError === 'name'} onChange={(e) => { setForm({ ...form, name: e.target.value }); setFormError(''); }} />
          {formError === 'name' && <span className="cg-field-error">{t.ecNeedName}</span>}</div>
        <div className="cg-field"><label htmlFor="c-role">{t.ecRole}</label>
          <input id="c-role" type="text" maxLength={80} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} /></div>
        <div className="cg-field"><label htmlFor="c-phone">{t.ecPhone}</label>
          <input id="c-phone" type="tel" inputMode="tel" maxLength={32} value={form.phone} aria-invalid={formError === 'phone'} onChange={(e) => { setForm({ ...form, phone: e.target.value }); setFormError(''); }} />
          {formError === 'phone' && <span className="cg-field-error">{t.ecBadPhone}</span>}</div>
        <div className="cg-field"><label htmlFor="c-notes">{t.ecNotes}</label>
          <input id="c-notes" type="text" maxLength={120} value={form.notes} placeholder={t.ecNotesPh} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
        <button type="button" className="cg-btn cg-btn-outline" onClick={add}>{t.ecAddBtn}</button>
      </div>
    </details>}

    <a className="cg-card cg-services" href={emergency ?? undefined} aria-disabled={!emergency}>
      <span className="cg-ico-tile cg-ico-red"><ShieldPlain size={20} /></span>
      <span className="cg-option-text"><strong>{t.ecServices(EMERGENCY_NUMBER)}</strong><span>{t.ecServicesSub}</span></span>
    </a>

    <div className="cg-field">
      <label htmlFor="helper-note">{t.ecNote}</label>
      <textarea id="helper-note" rows={2} maxLength={500} value={note} placeholder={t.ecNotePh} onChange={(e) => { setNote(e.target.value); changed(); }} />
      <span className="cg-small cg-muted">{t.ecNoteHint}</span>
    </div>

    <div className="cg-bottom">
      {status === 'failed' && <p role="alert" className="cg-error">{t.zSaveFail}</p>}
      {status === 'off' && <p role="alert" className="cg-error">{t.ecOff}</p>}
      <button type="button" className="cg-btn cg-btn-primary cg-btn-xl" disabled={status === 'saving'} onClick={() => void save()}>
        {status === 'saving' ? t.zSaving : status === 'saved' ? t.zSaved : t.ecSave}
      </button>
    </div>
  </div>;
}
