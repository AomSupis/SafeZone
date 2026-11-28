'use client';
import { useEffect, useRef } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MlMap, type Marker } from 'maplibre-gl';
import { circle, type Coordinate } from '../../lib/simulator';
import type { Place, Zone } from '../../lib/caregiver/data';
import { zoneRing } from './MapView';

const STYLE = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
const BRAND = '#6B3F69';

/** What is being edited: a circle (centre + radius) or a list of drawn corners. */
export type Draft = { kind: 'circle'; centre: Coordinate; radius: number } | { kind: 'polygon'; points: Coordinate[] };

type Props = {
  centre: Coordinate;
  otherZones?: Zone[];
  draft?: Draft | null;
  places?: Place[];
  /** Called with [lng, lat] when the map is tapped. */
  onTap?: (p: Coordinate) => void;
  /** Called with the map centre whenever it stops moving (used by the pin picker). */
  onCentre?: (p: Coordinate) => void;
  label: string;
  className?: string;
};

type Fc = GeoJSON.FeatureCollection;
const fc = (features: GeoJSON.Feature[]): Fc => ({ type: 'FeatureCollection', features });

function draftFeatures(d: Draft | null | undefined): GeoJSON.Feature[] {
  if (!d) return [];
  if (d.kind === 'circle') return [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [circle(d.centre, d.radius)] } }];
  if (d.points.length >= 3) return [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...d.points, d.points[0]]] } }];
  if (d.points.length === 2) return [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: d.points } }];
  return [];
}

export default function EditMap({ centre, otherZones = [], draft, places = [], onTap, onCentre, label, className }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const ready = useRef(false);
  const pending = useRef<(() => void) | null>(null);
  const markers = useRef<Marker[]>([]);
  const handlers = useRef({ onTap, onCentre });
  handlers.current = { onTap, onCentre };

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = new maplibregl.Map({ container: el.current, style: STYLE, center: centre, zoom: 15.5, attributionControl: { compact: true } });
    m.on('load', () => {
      m.addSource('others', { type: 'geojson', data: fc([]) });
      m.addLayer({ id: 'others-fill', type: 'fill', source: 'others', paint: { 'fill-color': BRAND, 'fill-opacity': 0.05 } });
      m.addLayer({ id: 'others-line', type: 'line', source: 'others', paint: { 'line-color': BRAND, 'line-width': 1.5, 'line-opacity': 0.5, 'line-dasharray': [2, 2] } });
      m.addSource('draft', { type: 'geojson', data: fc([]) });
      m.addLayer({ id: 'draft-fill', type: 'fill', source: 'draft', filter: ['==', '$type', 'Polygon'], paint: { 'fill-color': BRAND, 'fill-opacity': 0.12 } });
      m.addLayer({ id: 'draft-line', type: 'line', source: 'draft', paint: { 'line-color': BRAND, 'line-width': 3, 'line-dasharray': [3, 2] } });
      ready.current = true;
      pending.current?.();
      pending.current = null;
    });
    m.on('click', (e) => handlers.current.onTap?.([e.lngLat.lng, e.lngLat.lat]));
    m.on('moveend', () => { const c = m.getCenter(); handlers.current.onCentre?.([c.lng, c.lat]); });
    map.current = m;
    return () => { markers.current.forEach((mk) => mk.remove()); markers.current = []; m.remove(); map.current = null; ready.current = false; };
    // Created once; later centre changes go through easeTo below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { map.current?.easeTo({ center: centre, duration: 400 }); }, [centre[0], centre[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const draw = () => {
      (m.getSource('others') as GeoJSONSource | undefined)?.setData(fc(otherZones.map((z) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [zoneRing(z)] } }))));
      (m.getSource('draft') as GeoJSONSource | undefined)?.setData(fc(draftFeatures(draft)));
      markers.current.forEach((mk) => mk.remove());
      markers.current = [];
      const add = (node: HTMLElement, at: Coordinate) => markers.current.push(new maplibregl.Marker({ element: node }).setLngLat(at).addTo(m));
      places.forEach((p) => {
        const node = document.createElement('div');
        node.className = `cg-place-pin${p.kind === 'home' ? ' is-home' : ''}`;
        node.setAttribute('aria-label', p.name);
        node.title = p.name;
        const caption = document.createElement('span');
        caption.textContent = p.name;
        node.appendChild(caption);
        add(node, [p.longitude, p.latitude]);
      });
      if (draft?.kind === 'polygon') draft.points.forEach((pt, i) => {
        const node = document.createElement('div');
        node.className = `cg-corner${i === 0 ? ' is-first' : ''}`;
        node.textContent = String(i + 1);
        add(node, pt);
      });
      if (draft?.kind === 'circle') {
        const node = document.createElement('div');
        node.className = 'cg-centre-dot';
        add(node, draft.centre);
      }
    };
    if (ready.current) draw(); else pending.current = draw;
  }, [otherZones, draft, places]);

  return <div ref={el} className={className} role="application" aria-label={label} />;
}
