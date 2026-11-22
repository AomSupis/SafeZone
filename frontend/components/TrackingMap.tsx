'use client';
import { useEffect, useRef, useState } from 'react';
import AlertList from './AlertList';
import maplibregl, { Map, Marker } from 'maplibre-gl';

type Location = {id:number;patient_id:string;latitude:number;longitude:number;timestamp:string;accuracy_m:number;scenario:string};
type Zone = {name:string;latitude:number;longitude:number;radius_m:number};
type ZoneConfig = {revision:string;zones:Zone[]};
type Risk = {risk_level:string;geofence_state:string;reasons:string[];crossing:string|null;timestamp:string;configuration_revision:string};

// Great-circle destination points, using the backend's spherical Earth radius.
function boundary(zone: Zone): [number, number][] {
  const lat = zone.latitude * Math.PI / 180, lon = zone.longitude * Math.PI / 180;
  const angle = zone.radius_m / 6371000;
  return Array.from({length:97}, (_, i) => {
    const bearing = (i % 96) * 2 * Math.PI / 96;
    const y = Math.asin(Math.sin(lat)*Math.cos(angle)+Math.cos(lat)*Math.sin(angle)*Math.cos(bearing));
    const x = lon + Math.atan2(Math.sin(bearing)*Math.sin(angle)*Math.cos(lat), Math.cos(angle)-Math.sin(lat)*Math.sin(y));
    return [x*180/Math.PI,y*180/Math.PI];
  });
}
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
  const [zones, setZones] = useState<ZoneConfig>({revision:'unconfigured',zones:[]});
  const [risk, setRisk] = useState<Risk|null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!element.current || map.current) return;
    const m = new maplibregl.Map({ container: element.current, style: STYLE, center: [-0.1278, 51.5074], zoom: 15 });
    m.addControl(new maplibregl.NavigationControl(), 'top-right');
    m.on('load', () => {
      m.addSource('safe-zones', {type:'geojson',data:{type:'FeatureCollection',features:[]}});
      m.addLayer({id:'zone-fill',type:'fill',source:'safe-zones',paint:{'fill-color':'#087f5b','fill-opacity':0.12}});
      m.addLayer({id:'zone-border',type:'line',source:'safe-zones',paint:{'line-color':'#087f5b','line-width':2,'line-dasharray':[3,2]}});
      m.addSource('route', {type:'geojson', data: {type:'Feature', properties:{}, geometry:{type:'LineString',coordinates:[]}}});
      m.addLayer({id:'route-line',type:'line',source:'route',paint:{'line-color':'#087f5b','line-width':5,'line-opacity':0.85}});
    });
    map.current = m;
    return () => { marker.current?.remove(); marker.current = null; m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    let running = true;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const responses = await Promise.all([
          fetch(`${API}/patients/${PATIENT}/history?limit=1000`, {cache:'no-store',signal:controller.signal}),
          fetch(`${API}/patients/${PATIENT}/safe-zones`, {cache:'no-store',signal:controller.signal}),
          fetch(`${API}/patients/${PATIENT}/risk`, {cache:'no-store',signal:controller.signal}),
        ]);
        for (const [index,response] of responses.entries()) {
          if (!response.ok && !(index === 2 && response.status === 404)) throw new Error(`API HTTP ${response.status}`);
        }
        const items = await responses[0].json() as Location[];
        const config = await responses[1].json() as ZoneConfig;
        const assessment = responses[2].status === 404 ? null : await responses[2].json() as Risk;
        if (running) {setHistory(items);setLatest(items.at(-1) || null);setZones(config);setRisk(assessment);setError('');}
      } catch (e) { if (running) setError(e instanceof Error ? e.message : 'Cannot reach API'); }
      finally { if (running) timer = setTimeout(refresh,2000); }
    }
    void refresh();
    const clock = setInterval(() => setNow(Date.now()),1000);
    return () => {running=false;controller.abort();clearTimeout(timer);clearInterval(clock);};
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
    if (m.getSource('route')) draw(); else m.once('load', draw);
    if (!marker.current) marker.current = new maplibregl.Marker({color:'#dc5038'}).setLngLat(position).addTo(m);
    else marker.current.setLngLat(position);
    m.easeTo({center:position,duration:650});
    return () => {m.off('load',draw);};
  }, [history]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const draw = () => {
      const source = m.getSource('safe-zones') as maplibregl.GeoJSONSource | undefined;
      source?.setData({type:'FeatureCollection',features:zones.zones.map(zone => ({
        type:'Feature',properties:{name:zone.name},geometry:{type:'Polygon',coordinates:[boundary(zone)]},
      }))});
    };
    if (m.getSource('safe-zones')) draw(); else m.once('load',draw);
    return () => {m.off('load',draw);};
  }, [zones]);

  const riskStale = risk && (now-new Date(risk.timestamp).getTime()>30000);
  const configChanged = risk && risk.configuration_revision !== zones.revision;
  const age = latest ? Math.round((now-new Date(latest.timestamp).getTime())/1000) : null;
  return <section className="layout"><aside className="panel"><h2>Patient 001</h2><p className="muted">Live simulated tracking</p><div className="stat"><span>Status</span><strong>{error || !latest ? 'Waiting for GPS' : age !== null && age > 30 ? 'Stale location' : 'Receiving GPS'}</strong></div><div className="stat"><span>Scenario</span><strong>{latest?.scenario || '—'}</strong></div><div className="stat"><span>Recorded points</span><strong>{history.length}</strong></div><div className="stat"><span>Latest GPS time</span><strong>{latest ? new Date(latest.timestamp).toLocaleTimeString() : '—'}</strong></div><div className="stat"><span>Accuracy</span><strong>{latest ? `${latest.accuracy_m} m` : '—'}</strong></div>{error && <p className="warning">{error}. Start the backend and simulator.</p>}<div className="risk-card" aria-live="polite">
    <h3>Geofence risk</h3>
    <strong>{error ? 'Unavailable' : configChanged ? 'Awaiting GPS after zone change' : !risk ? 'Awaiting assessment' : riskStale ? 'Stale assessment' : risk.risk_level === 'REVIEW' ? 'Caregiver review suggested' : risk.risk_level === 'LOW' ? 'Low — inside safe zone' : 'Unknown'}</strong>
    {risk && !error && !configChanged && <><p>{risk.reasons.join(' ')}</p><p className="muted">Assessed {new Date(risk.timestamp).toLocaleTimeString()}{riskStale ? ' (historical reading)' : ''}</p>{risk.crossing && <p>Latest crossing: {risk.crossing}</p>}</>}
    <h3>Safe zones</h3>
    {zones.zones.length ? <ul>{zones.zones.map((zone,index) => <li key={index}>{zone.name} · {zone.radius_m} m radius</li>)}</ul> : <p>No safe zones configured. Configure via the API.</p>}
    <p className="muted">Dashed green boundaries show configured safe zones.</p>
  </div><AlertList api={API} patient={PATIENT}/><p className="muted small">A route deviation is not automatically a safety emergency. These rules assess zone membership only; they do not predict danger.</p></aside><div className="map-shell"><div ref={element} className="map" role="img" aria-label="Map of simulated patient route"/></div></section>;
}
