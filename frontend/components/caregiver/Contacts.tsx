'use client';
import { useState } from 'react';
import { BackBar } from './ui';
import { Plus, ShieldPlain } from './Icons';
import ContactList from './ContactList';
import { moveContact } from '../../lib/caregiver/contact-order';
import { useApp } from './context';
import { EMERGENCY_NUMBER, telHref } from '../../lib/caregiver/config';
import type { EmergencyContact } from '../../lib/caregiver/data';
import { ApiError } from '../../lib/api';

const PHONE = /^\+?[0-9][0-9 ()-]{2,31}$/;


export default function Contacts() {
  const { t, data, saveContacts } = useApp();
  const [list, setList] = useState<EmergencyContact[]>(() => data.contacts);
  const [note, setNote] = useState(() => data.helperNote);
  const [form, setForm] = useState({ name: '', role: '', phone: '', notes: '' });
  const [formError, setFormError] = useState<'' | 'name' | 'phone'>('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'failed' | 'off'>('idle');
  const [sorting, setSorting] = useState(false);
  const changed = () => setStatus('idle');

  async function save() {
    if (status === 'saving' || sorting) return;
    const hasDraft = Object.values(form).some((value) => value.trim());
    if (hasDraft && !form.name.trim()) { setFormError('name'); return; }
    if (hasDraft && !PHONE.test(form.phone.trim())) { setFormError('phone'); return; }
    const next = hasDraft
      ? [...list, { name: form.name.trim(), role: form.role.trim(), phone: form.phone.trim(), notes: form.notes.trim() }]
      : list;
    setFormError('');
    setStatus('saving');
    try {
      await saveContacts(next, note.trim());
      setList(next);
      setForm({ name: '', role: '', phone: '', notes: '' });
      setStatus('saved');
    } catch (e) {
      // 404 here means the API keeps contacts switched off (it only serves them with SAFEZONE_DEMO=1).
      setStatus(e instanceof ApiError && e.status === 404 ? 'off' : 'failed');
    }
  }

  const emergency = telHref(EMERGENCY_NUMBER);
  return <div className="cg-page cg-contacts-page">
    <BackBar title={<h1 className="cg-h2 cg-inline">{t.ecTitle}</h1>} label={t.backToSettings} />
    <p className="cg-small cg-muted">{t.ecIntro}</p>

    {list.length === 0 ? <p className="cg-card cg-muted">{t.ecEmpty}</p> :
      <ContactList contacts={list} disabled={status === 'saving'} onDraggingChange={setSorting}
        onReorder={(from, to) => { setList(current => moveContact(current, from, to)); changed(); }}
        onRemove={index => { setList(current => current.filter((_, i) => i !== index)); changed(); }}/>}

    <fieldset className="cg-card cg-contact-editor" disabled={status === 'saving' || sorting}>
    {list.length < 10 && <details className="cg-add">
      <summary><Plus size={18} />{t.ecAdd}</summary>
      <div className="cg-add-body">
        <div className="cg-field"><label htmlFor="c-name">{t.ecName}</label>
          <input id="c-name" type="text" maxLength={80} value={form.name} aria-invalid={formError === 'name'} onChange={(e) => { setForm({ ...form, name: e.target.value }); setFormError(''); changed(); }} />
          {formError === 'name' && <span className="cg-field-error">{t.ecNeedName}</span>}</div>
        <div className="cg-field"><label htmlFor="c-role">{t.ecRole}</label>
          <input id="c-role" type="text" maxLength={80} value={form.role} onChange={(e) => { setForm({ ...form, role: e.target.value }); changed(); }} /></div>
        <div className="cg-field"><label htmlFor="c-phone">{t.ecPhone}</label>
          <input id="c-phone" type="tel" inputMode="tel" maxLength={32} value={form.phone} aria-invalid={formError === 'phone'} onChange={(e) => { setForm({ ...form, phone: e.target.value }); setFormError(''); changed(); }} />
          {formError === 'phone' && <span className="cg-field-error">{t.ecBadPhone}</span>}</div>
        <div className="cg-field"><label htmlFor="c-notes">{t.ecNotes}</label>
          <input id="c-notes" type="text" maxLength={120} value={form.notes} placeholder={t.ecNotesPh} onChange={(e) => { setForm({ ...form, notes: e.target.value }); changed(); }} /></div>
      </div>
    </details>}
      <button type="button" className="cg-btn cg-btn-primary" disabled={status === 'saving' || sorting} aria-busy={status === 'saving'} onClick={() => void save()}>
        {status === 'saving' ? t.zSaving : t.ecSave}
      </button>
      {status === 'saved' && <p role="status" className="cg-small cg-muted">{t.zSaved}</p>}
      {status === 'failed' && <p role="alert" className="cg-error">{t.zSaveFail}</p>}
      {status === 'off' && <p role="alert" className="cg-error">{t.ecOff}</p>}
    </fieldset>

    <a className="cg-card cg-services" href={emergency ?? undefined} aria-disabled={!emergency}>
      <span className="cg-ico-tile cg-ico-red"><ShieldPlain size={20} /></span>
      <span className="cg-option-text"><strong>{t.ecServices(EMERGENCY_NUMBER)}</strong><span>{t.ecServicesSub}</span></span>
    </a>

    <div className="cg-card cg-field">
      <label htmlFor="helper-note">{t.ecNote}</label>
      <textarea id="helper-note" rows={2} maxLength={500} value={note} disabled={status === 'saving'} placeholder={t.ecNotePh} onChange={(e) => { setNote(e.target.value); changed(); }} />
      <span className="cg-small cg-muted">{t.ecNoteHint}</span>
    </div>

  </div>;
}
