'use client';
import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { clampSheetOffset, expandedAfterDrag } from '../../lib/caregiver/map-sheet';
import { Down } from './Icons';

export type SheetMetrics = { visible: number; container: number };
export default function MapControlsSheet({ children, label, expandLabel, collapseLabel, hint, onMetrics }: {
  children: ReactNode; label: string; expandLabel: string; collapseLabel: string; hint: string;
  onMetrics: (metrics: SheetMetrics) => void;
}) {
  const id = useId();
  const sheet = useRef<HTMLElement>(null); const handle = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(true); const [dragging, setDragging] = useState(false);
  const [offset, setOffset] = useState(0);
  const [geometry, setGeometry] = useState({ height: 0, peek: 52, container: 0 });
  const drag = useRef<{ pointer: number; y: number; offset: number; at: number } | null>(null);
  const suppressClick = useRef(false);
  const travel = Math.max(0, geometry.height - geometry.peek);
  useEffect(() => {
    const element = sheet.current; const button = handle.current; const parent = element?.parentElement;
    if (!element || !button || !parent) return;
    const measure = () => {
      const next = { height: element.getBoundingClientRect().height, peek: button.getBoundingClientRect().height, container: parent.clientHeight };
      setGeometry(previous => Object.keys(next).every(key => next[key as keyof typeof next] === previous[key as keyof typeof next]) ? previous : next);
    };
    const observer = new ResizeObserver(measure); observer.observe(element); observer.observe(button); observer.observe(parent); measure();
    return () => observer.disconnect();
  }, []);
  useEffect(() => { if (!drag.current) setOffset(expanded ? 0 : travel); }, [expanded, travel]);
  useEffect(() => {
    onMetrics({ visible: Math.max(geometry.peek, geometry.height - clampSheetOffset(offset, travel)), container: geometry.container });
  }, [geometry, offset, travel, onMetrics]);
  function snap(next: boolean) { setExpanded(next); setOffset(next ? 0 : travel); }
  function begin(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    drag.current = { pointer: event.pointerId, y: event.clientY, offset, at: performance.now() };
    event.currentTarget.setPointerCapture(event.pointerId); setDragging(true);
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.pointer !== event.pointerId) return;
    setOffset(clampSheetOffset(drag.current.offset + event.clientY - drag.current.y, travel));
  }
  function end(event: PointerEvent<HTMLButtonElement>, cancel = false) {
    const gesture = drag.current; if (!gesture || gesture.pointer !== event.pointerId) return;
    drag.current = null; setDragging(false);
    const distance = event.clientY - gesture.y;
    if (cancel) { snap(expanded); return; }
    if (Math.abs(distance) > 6) {
      suppressClick.current = true;
      snap(expandedAfterDrag(gesture.offset + distance, travel, distance, performance.now() - gesture.at));
    } else setOffset(expanded ? 0 : travel);
  }
  return <section ref={sheet} className={`cg-sheet cg-map-controls${dragging ? ' is-dragging' : ''}${expanded ? '' : ' is-collapsed'}`} aria-label={label}
    style={{ transform: `translate3d(0, ${clampSheetOffset(offset, travel)}px, 0)` }}>
    <button ref={handle} type="button" className="cg-sheet-handle" aria-expanded={expanded} aria-controls={id} aria-label={expanded ? collapseLabel : expandLabel}
      onPointerDown={begin} onPointerMove={move} onPointerUp={event => end(event)} onPointerCancel={event => end(event, true)} onLostPointerCapture={event => { if (drag.current) end(event, true); }}
      onClick={event => {
        if (suppressClick.current && event.detail !== 0) { suppressClick.current = false; return; }
        snap(!expanded);
      }}
      onKeyDown={event => { if (['ArrowDown', 'End', 'ArrowUp', 'Home'].includes(event.key)) { event.preventDefault(); snap(event.key === 'ArrowUp' || event.key === 'Home'); } }}>
      <span className="cg-sheet-grip" aria-hidden="true"/><span className="cg-sheet-handle-label">{expanded ? hint : expandLabel}<Down size={14}/></span>
    </button>
    <div id={id} className="cg-sheet-content" inert={!expanded} aria-hidden={!expanded} aria-live="polite">{children}</div>
  </section>;
}
