'use client';
import { useEffect, useRef, useState } from 'react';
import maplibregl, { Map, Marker } from 'maplibre-gl';

type Location = {id:number;patient_id:string;latitude:number;longitude:number;timestamp:string;accuracy_m:number;scenario:string};
const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
const PATIENT = 'patient_001';
const STYLE = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';

export default function TrackingMap() {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<Map | null>(null);
  const marker = useRef<Marker | null>(null);
  const [latest, setLatest] = useState<Location|null>(null);
  const [history, setHistory] = useState<Location[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!element.current || map.current) return;
    const m = new maplibregl.Map({ container: element.current, style: STYLE, center: [-0.1278, 51.5074], zoom: 15 });
    m.addControl(new maplibregl.NavigationControl(), 'top-right');
    m.on('load', () => {
      m.addSource('route', {type:'geojson', data: {type:'Feature', properties:{}, geometry:{type:'LineString',coordinates:[]}}});
      m.addLayer({id:'route-line',type:'line',source:'route',paint:{'line-color':'#087f5b','line-width':5,'line-opacity':0.85}});
    });
    map.current = m;
    return () => { marker.current?.remove(); marker.current = null; m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    let running = true;
    async function refresh() {
      try {
        const response = await fetch(`${API}/patients/${PATIENT}/history?limit=1000`, {cache:'no-store'});
        if (!response.ok) throw new Error(response.status===404 ? 'No data yet' : `API HTTP ${response.status}`);
        const items = await response.json() as Location[];
        if (running) {setHistory(items);setLatest(items.at(-1) || null);setError('');}
      } catch (e) { if (running) setError(e instanceof Error ? e.message : 'Cannot reach API'); }
    }
    refresh();const interval = setInterval(refresh, 2000);
    return () => {running=false;clearInterval(interval);};
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m || history.length===0) return;
    const last = history[history.length-1];
    const position: [number,number] = [last.longitude,last.latitude];
    const draw = () => {
      const source = m.getSource('route') as maplibregl.GeoJSONSource | undefined;
      source?.setData({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:history.map(p=>[p.longitude,p.latitude])}});
    };
    if (m.isStyleLoaded()) draw(); else m.once('load', draw);
    if (!marker.current) marker.current = new maplibregl.Marker({color:'#dc5038'}).setLngLat(position).addTo(m);
    else marker.current.setLngLat(position);
    m.easeTo({center:position,duration:650});
  }, [history]);

  const age = latest ? Math.round((Date.now()-new Date(latest.timestamp).getTime())/1000) : null;
  return <section className="layout"><aside className="panel"><h2>Patient 001</h2><p className="muted">Live simulated tracking</p><div className="stat"><span>Status</span><strong>{error || !latest ? 'Waiting for GPS' : age !== null && age > 30 ? 'Stale location' : 'Receiving GPS'}</strong></div><div className="stat"><span>Scenario</span><strong>{latest?.scenario || '—'}</strong></div><div className="stat"><span>Recorded points</span><strong>{history.length}</strong></div><div className="stat"><span>Latest GPS time</span><strong>{latest ? new Date(latest.timestamp).toLocaleTimeString() : '—'}</strong></div><div className="stat"><span>Accuracy</span><strong>{latest ? `${latest.accuracy_m} m` : '—'}</strong></div>{error && <p className="warning">{error}. Start the backend and simulator.</p>}<p className="muted small">A route deviation is not automatically a safety emergency. ML risk detection will be added after the tracking pipeline works.</p></aside><div className="map-shell"><div ref={element} className="map" role="img" aria-label="Map of simulated patient route"/></div></section>;
}
