'use client';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { contactDropIndex } from '../../lib/caregiver/contact-order';
import { telHref } from '../../lib/caregiver/config';
import type { EmergencyContact } from '../../lib/caregiver/data';
import { Phone } from './Icons';
import { useApp } from './context';

const COLOURS = ['#5B6B8C', '#6E7F4E', '#7A6F68', '#8A5A44', '#4E6E7F'];
type Preview = { from: number; to: number; top: number; left: number; width: number };
type Gesture = { pointer: number; from: number; to: number; startY: number; y: number; offset: number; left: number; width: number; active: boolean; scroller: HTMLElement };

export default function ContactList({ contacts, disabled, onReorder, onRemove, onDraggingChange }: {
  contacts: EmergencyContact[]; disabled: boolean; onReorder: (from: number, to: number) => void; onRemove: (index: number) => void;
  onDraggingChange: (dragging: boolean) => void;
}) {
  const { t } = useApp();
  const list = useRef<HTMLOListElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const keys = useRef(new WeakMap<EmergencyContact, number>());
  const nextKey = useRef(0);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [announcement, setAnnouncement] = useState<{ name: string; to: number } | null>(null);
  const dragging = preview !== null;

  function target(y: number, from: number) {
    const rows = Array.from(list.current?.children ?? []);
    return contactDropIndex(y, rows.map(row => { const r = row.getBoundingClientRect(); return r.top + r.height / 2; }), from);
  }
  function update(g: Gesture) {
    g.to = target(g.y, g.from);
    setPreview({ from: g.from, to: g.to, top: g.y - g.offset, left: g.left, width: g.width });
  }
  function cancel() { gesture.current = null; setPreview(null); onDraggingChange(false); }
  function reorder(from: number, to: number) {
    if (from === to) return;
    setAnnouncement({ name: contacts[from].name, to });
    onReorder(from, to);
  }
  function begin(event: PointerEvent<HTMLButtonElement>, from: number) {
    if (disabled || contacts.length < 2 || !event.isPrimary || event.button !== 0 || gesture.current) return;
    const row = event.currentTarget.closest('li');
    const scroller = event.currentTarget.closest<HTMLElement>('.cg-contacts-page');
    if (!row || !scroller) return;
    const r = row.getBoundingClientRect();
    gesture.current = { pointer: event.pointerId, from, to: from, startY: event.clientY, y: event.clientY,
      offset: event.clientY - r.top, left: r.left, width: r.width, active: false, scroller };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const g = gesture.current;
    if (!g || g.pointer !== event.pointerId) return;
    g.y = event.clientY;
    if (!g.active && Math.abs(g.y - g.startY) < 5) return;
    if (!g.active) onDraggingChange(true);
    g.active = true;
    event.preventDefault();
    update(g);
  }
  function end(event: PointerEvent<HTMLButtonElement>, cancelled = false) {
    const g = gesture.current;
    if (!g || g.pointer !== event.pointerId) return;
    if (!cancelled && g.active) reorder(g.from, target(event.clientY, g.from));
    cancel();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function keyboard(event: KeyboardEvent<HTMLButtonElement>, from: number) {
    if (event.key === 'Escape') { cancel(); return; }
    if (disabled || dragging) return;
    const to = event.key === 'ArrowUp' ? from - 1 : event.key === 'ArrowDown' ? from + 1
      : event.key === 'Home' ? 0 : event.key === 'End' ? contacts.length - 1 : null;
    if (to === null) return;
    event.preventDefault();
    reorder(from, Math.max(0, Math.min(contacts.length - 1, to)));
  }
  useEffect(() => {
    if (!dragging) return;
    let frame: number;
    const tick = () => {
      const g = gesture.current;
      if (!g?.active) return;
      const r = g.scroller.getBoundingClientRect();
      const speed = g.y < r.top + 64 ? -Math.min(12, (r.top + 64 - g.y) / 5)
        : g.y > r.bottom - 64 ? Math.min(12, (g.y - r.bottom + 64) / 5) : 0;
      if (speed) { g.scroller.scrollTop += speed; update(g); }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const escape = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') cancel(); };
    window.addEventListener('keydown', escape);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('keydown', escape); };
  }, [dragging]);

  return <>
    {contacts.length > 1 && <p className="cg-small cg-muted cg-contact-drag-hint">{t.ecDragHint}</p>}
    <span className="cg-contact-sr" id="contact-reorder-help">{t.ecDragKeyboard}</span>
    <span className="cg-contact-sr" role="status" aria-live="polite">{announcement ? t.ecMoved(announcement.name, announcement.to + 1, contacts.length) : ''}</span>
    <ol ref={list} className={`cg-contact-list${dragging ? ' is-reordering' : ''}`}>
      {contacts.map((c, i) => {
        if (!keys.current.has(c)) keys.current.set(c, ++nextKey.current);
        const href = telHref(c.phone);
        const dropping = preview && preview.from !== preview.to && preview.to === i;
        return <li key={keys.current.get(c)} className={`cg-card cg-contact${preview?.from === i ? ' is-dragging' : ''}${dropping ? preview.from < i ? ' drop-after' : ' drop-before' : ''}`}>
          <span className="cg-order">{i + 1}</span>
          <span className="cg-avatar" style={{ background: COLOURS[i % COLOURS.length], width: 40, height: 40, fontSize: 15 }}>{c.name.slice(0, 1).toUpperCase()}</span>
          <span className="cg-option-text"><strong>{c.name}</strong>{c.role && <span>{c.role}</span>}<span className="cg-contact-phone">{c.phone}</span>{c.notes && <span className="cg-brand-text cg-b">{c.notes}</span>}</span>
          <button type="button" className="cg-contact-grip" aria-label={t.ecDrag(c.name)} aria-describedby="contact-reorder-help" disabled={disabled || contacts.length < 2}
            onPointerDown={event => begin(event, i)} onPointerMove={move} onPointerUp={event => end(event)} onPointerCancel={event => end(event, true)}
            onLostPointerCapture={event => { if (gesture.current) end(event, true); }} onKeyDown={event => keyboard(event, i)}>
            <svg width="20" height="24" viewBox="0 0 20 24" aria-hidden="true" fill="currentColor">{[6, 12, 18].flatMap(y => [7, 13].map(x => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6"/>))}</svg>
          </button>
          <span className="cg-contact-actions">
            {href && <a className="cg-round cg-round-brand" href={href} aria-label={t.ecCall(c.name)} onClick={event => { if (dragging) event.preventDefault(); }}><Phone size={20}/></a>}
            <button type="button" className="cg-link cg-link-danger" aria-label={t.ecRemove(c.name)} disabled={disabled || dragging} onClick={() => onRemove(i)}>×</button>
          </span>
        </li>;
      })}
    </ol>
    {preview && <div className="cg-contact-drag-preview" aria-hidden="true" style={{ top: preview.top, left: preview.left, width: preview.width }}><strong>{contacts[preview.from].name}</strong><span>{contacts[preview.from].phone}</span></div>}
  </>;
}
