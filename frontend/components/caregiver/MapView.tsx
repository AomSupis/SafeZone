'use client';
import { useEffect, useRef } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MlMap, type Marker } from 'maplibre-gl';
import { circle, type Coordinate } from '../../lib/simulator';
import { USUAL_ROUTE } from '../../lib/caregiver/patient';
import type { Location, Risk, RouteStep, Zone } from '../../lib/caregiver/data';

const STYLE = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
const C = { brand: '#6B3F69', outside: '#B42318', detour: '#1D4ED8', stale: '#A89C94' };

type Props = {
  history: Location[];
  zones: Zone[];
  mode: 'live' | 'history' | 'mini';
  stale?: boolean;
  risks?: Risk[];
  steps?: RouteStep[];
  showUsualRoute?: boolean;
  bottomPadding?: number;
  centreSignal?: number;
  label: string;
  className?: string;
};

type Feature = GeoJSON.Feature<GeoJSON.Geometry, { c?: string }>;
const fc = (features: Feature[]): GeoJSON.FeatureCollection<GeoJSON.Geometry, { c?: string }> => ({ type: 'FeatureCollection', features });
const line = (coords: Coordinate[], c = C.brand): Feature => ({ type: 'Feature', properties: { c }, geometry: { type: 'LineString', coordinates: coords } });

/** A safe zone as a GeoJSON polygon: circles are approximated, drawn zones are closed. */
export function zoneRing(z: Zone): Coordinate[] {
  if (z.shape === 'polygon') {
    const ring = z.points.map(([lat, lng]) => [lng, lat] as Coordinate);
    return ring.length ? [...ring, ring[0]] : ring;
  }
  return circle([z.longitude, z.latitude], z.radius_m);
}
const zoneFeature = (z: Zone): Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [zoneRing(z)] } });

/** Splits the walk into runs of one colour: outside zone, on a detour, or normal. */
function colouredWalk(history: Location[], risks: Risk[], steps: RouteStep[] | undefined): Feature[] {
  const state = new Map(risks.map((r) => [r.location_id, r.geofence_state]));
  const detour = new Map(steps?.map((s) => [s.location.id, s.reading.active]) ?? []);
  const colourOf = (l: Location) => (state.get(l.id) === 'outside' ? C.outside : detour.get(l.id) ? C.detour : C.brand);
  const out: Feature[] = [];
  let run: Coordinate[] = [];
  let colour = '';
  history.forEach((l, i) => {
    const p: Coordinate = [l.longitude, l.latitude];
    const c = colourOf(l);
    if (i > 0 && c !== colour) { out.push(line(run, colour)); run = [run[run.length - 1]]; }
    colour = c;
    run.push(p);
  });
  if (run.length > 1) out.push(line(run, colour));
  return out;
}

export default function MapView({ history, zones, mode, stale, risks = [], steps, showUsualRoute, bottomPadding = 0, centreSignal = 0, label, className }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const ready = useRef(false);
  const fitted = useRef(false);
  const pending = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = new maplibregl.Map({ container: el.current, style: STYLE, center: USUAL_ROUTE[0], zoom: 15, attributionControl: { compact: true }, interactive: mode !== 'mini' });
    m.on('load', () => {
      m.addSource('zones', { type: 'geojson', data: fc([]) });
      m.addLayer({ id: 'zone-fill', type: 'fill', source: 'zones', paint: { 'fill-color': C.brand, 'fill-opacity': 0.07 } });
      m.addLayer({ id: 'zone-line', type: 'line', source: 'zones', paint: { 'line-color': C.brand, 'line-width': 2, 'line-dasharray': [3, 2.5] } });
      m.addSource('usual', { type: 'geojson', data: fc([]) });
      m.addLayer({ id: 'usual', type: 'line', source: 'usual', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': C.brand, 'line-width': 10, 'line-opacity': 0.18 } });
      m.addSource('walk', { type: 'geojson', data: fc([]) });
      m.addLayer({ id: 'walk-casing', type: 'line', source: 'walk', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': 9 } });
      m.addLayer({ id: 'walk', type: 'line', source: 'walk', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['coalesce', ['get', 'c'], C.brand], 'line-width': 5, 'line-opacity': 0.85 } });
      m.addSource('accuracy', { type: 'geojson', data: fc([]) });
      m.addLayer({ id: 'accuracy', type: 'fill', source: 'accuracy', paint: { 'fill-color': ['coalesce', ['get', 'c'], C.brand], 'fill-opacity': 0.16 } });
      ready.current = true;
      pending.current?.();
      pending.current = null;
    });
    map.current = m;
    return () => { marker.current?.remove(); marker.current = null; m.remove(); map.current = null; ready.current = false; };
  }, [mode]);

  // Data layers and marker.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const draw = () => {
      const latest = history.at(-1);
      (m.getSource('zones') as GeoJSONSource | undefined)?.setData(fc(zones.map(zoneFeature)));
      (m.getSource('usual') as GeoJSONSource | undefined)?.setData(fc(showUsualRoute ? [line(USUAL_ROUTE)] : []));
      const walk = mode === 'live' ? [line(history.slice(-150).map((l) => [l.longitude, l.latitude] as Coordinate))] : colouredWalk(history, risks, steps);
      (m.getSource('walk') as GeoJSONSource | undefined)?.setData(fc(history.length > 1 ? walk : []));
      (m.getSource('accuracy') as GeoJSONSource | undefined)?.setData(fc(latest ? [{ type: 'Feature', properties: { c: stale ? C.stale : C.brand }, geometry: { type: 'Polygon', coordinates: [circle([latest.longitude, latest.latitude], Math.max(5, latest.accuracy_m))] } }] : []));
      if (!latest) return;
      const pos: Coordinate = [latest.longitude, latest.latitude];
      if (!marker.current) {
        const dot = document.createElement('div');
        dot.className = 'cg-marker';
        dot.textContent = 'M';
        dot.setAttribute('aria-hidden', 'true');
        marker.current = new maplibregl.Marker({ element: dot }).setLngLat(pos).addTo(m);
      } else marker.current.setLngLat(pos);
      marker.current.getElement().classList.toggle('is-stale', !!stale);
      if (!fitted.current) {
        fitted.current = true;
        if (mode === 'live') m.jumpTo({ center: pos, zoom: 16 });
        else {
          const b = new maplibregl.LngLatBounds(pos, pos);
          history.forEach((l) => b.extend([l.longitude, l.latitude]));
          if (showUsualRoute) USUAL_ROUTE.forEach((p) => b.extend(p));
          m.fitBounds(b, { padding: 40, maxZoom: 17, duration: 0 });
        }
      } else if (mode === 'live') m.easeTo({ center: pos, duration: 600 });
    };
    if (ready.current) draw(); else pending.current = draw;
  }, [history, zones, risks, steps, stale, mode, showUsualRoute]);

  useEffect(() => {
    const current = map.current;
    if (current) current.setPadding({ top: 72, bottom: Math.max(0, Math.min(bottomPadding, current.getContainer().clientHeight - 96)), left: 0, right: 0 });
  }, [bottomPadding]);

  useEffect(() => {
    const latest = history.at(-1);
    if (centreSignal && latest) map.current?.easeTo({ center: [latest.longitude, latest.latitude], zoom: 16, duration: 500 });
    // Only react to explicit recentre requests.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centreSignal]);

  return <div ref={el} className={className} role="img" aria-label={label} />;
}
