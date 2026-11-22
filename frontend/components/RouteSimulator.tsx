'use client';
import {useEffect, useRef, useState} from 'react';
import maplibregl from 'maplibre-gl';
import type {Coordinate, RouteReading} from '../lib/simulator';
import {HOME, USUAL_ROUTE, EXIT_ROUTE, DETOUR_ROUTE, assessRoutePoint, CONFIRM_READINGS, circle, distance, routeLength, sampleRoute} from '../lib/simulator';
import AlertList from './AlertList';

const API=process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
type Risk={risk_level:string;geofence_state:string;reasons:string[];crossing:string|null;timestamp:string};
type Mode='editing'|'starting'|'playing'|'paused'|'complete'|'error';
type Run={patient:string;points:Coordinate[];next:number;accuracy:number;tolerance:number;generation:number};
const line=(points:Coordinate[]):GeoJSON.Feature<GeoJSON.LineString> => ({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:points.length>1?points:[]}});

export default function RouteSimulator() {
  const host=useRef<HTMLDivElement>(null);
  const map=useRef<maplibregl.Map|null>(null);
  const marker=useRef<maplibregl.Marker|null>(null);
  const [ready,setReady]=useState(false);
  const [path,setPath]=useState<Coordinate[]>([HOME]);
  const [travelled,setTravelled]=useState<Coordinate[]>([]);
  const [radius,setRadius]=useState(300);
  const [routeReading, setRouteReading] = useState<RouteReading|null>(null);
  const [tolerance, setTolerance] = useState(40);
  const [accuracy,setAccuracy]=useState(8);
  const [pace,setPace]=useState(250);
  const [freehand,setFreehand]=useState(false);
  const [showUsual,setShowUsual]=useState(true);
  const [mode,setMode]=useState<Mode>('editing');
  const [risk,setRisk]=useState<Risk|null>(null);
  const [patient,setPatient]=useState<string|null>(null);
  const [progress,setProgress]=useState({sent:0,total:0});
  const [error,setError]=useState('');
  const [mapError,setMapError]=useState('');
  const [clock,setClock]=useState(Date.now());
  const run=useRef<Run|null>(null);
  const generation=useRef(0);
  const playing=useRef(false);
  const busy=useRef(false);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const request=useRef<AbortController|null>(null);
  const edit=useRef(true);
  const drawing=useRef(false);
  const free=useRef(false);
  const paceRef=useRef(pace);
  const locked=mode==='starting'||mode==='playing'||mode==='paused';
  edit.current=!locked;
  free.current=freehand;
  paceRef.current=pace;

  function append(point:Coordinate) {
    if (!edit.current) return;
    setPath(previous=>previous.length>=250 || distance(previous[previous.length-1],point)<5 ? previous : [...previous,point]);
  }

  useEffect(()=>{
    if (!host.current) return;
    const m=new maplibregl.Map({container:host.current,style:'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',center:HOME,zoom:14.8});
    map.current=m;
    m.addControl(new maplibregl.NavigationControl(),'top-right');
    m.doubleClickZoom.disable();
    m.on('error',()=>setMapError('Some map tiles could not load. Check your connection; route controls remain available.'));
    m.on('load',()=>{
      m.addSource('zone',{type:'geojson',data:{type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[circle(HOME,300)]}}});
      m.addLayer({id:'zone-fill',type:'fill',source:'zone',paint:{'fill-color':'#0e886e','fill-opacity':.065}});
      m.addLayer({id:'zone-edge',type:'line',source:'zone',paint:{'line-color':'#2d947d','line-width':2,'line-dasharray':[4,3]}});
      m.addSource('usual',{type:'geojson',data:line(USUAL_ROUTE)});
      m.addLayer({id:'usual-halo',type:'line',source:'usual',paint:{'line-color':'#8874b3','line-width':14,'line-opacity':.13}});
      m.addLayer({id:'usual-line',type:'line',source:'usual',paint:{'line-color':'#8874b3','line-width':5,'line-opacity':.4,'line-dasharray':[2,1]}});
      for (const id of ['draft','travelled']) m.addSource(id,{type:'geojson',data:line([])});
      m.addLayer({id:'draft-line',type:'line',source:'draft',paint:{'line-color':'#e89b35','line-width':3,'line-dasharray':[2,2]}});
      m.addSource('vertices',{type:'geojson',data:{type:'FeatureCollection',features:[]}});
      m.addLayer({id:'vertices-dot',type:'circle',source:'vertices',paint:{'circle-color':'#fff','circle-stroke-color':'#d38a29','circle-stroke-width':2,'circle-radius':4}});
      m.addLayer({id:'travelled-line',type:'line',source:'travelled',paint:{'line-color':'#087f5b','line-width':5}});
      m.addSource('detour-start', {type:'geojson', data:{type:'FeatureCollection', features:[]}});
      m.addLayer({id:'detour-start-dot', type:'circle', source:'detour-start',
        paint:{'circle-radius':8, 'circle-color':'#ac3d66', 'circle-stroke-width':3, 'circle-stroke-color':'white'}});
      setReady(true);
    });
    const home=document.createElement('div');home.className='sim-home';home.textContent='H';home.setAttribute('aria-label','Home');
    new maplibregl.Marker({element:home}).setLngLat(HOME).addTo(m);
    m.on('click',e=>{if(!free.current) append([e.lngLat.lng,e.lngLat.lat]);});
    m.on('mousedown',e=>{if(free.current&&edit.current){drawing.current=true;append([e.lngLat.lng,e.lngLat.lat]);}});
    m.on('mousemove',e=>{if(drawing.current) append([e.lngLat.lng,e.lngLat.lat]);});
    const end=()=>{drawing.current=false;};
    m.on('mouseup',end);window.addEventListener('mouseup',end);
    m.on('touchstart',e=>{if(free.current&&edit.current&&e.points.length===1){drawing.current=true;append([e.lngLat.lng,e.lngLat.lat]);}});
    m.on('touchmove',e=>{if(drawing.current&&e.points.length===1) append([e.lngLat.lng,e.lngLat.lat]);});
    m.on('touchend',end);m.on('touchcancel',end);
    return ()=>{playing.current=false;generation.current++;request.current?.abort();if(timer.current)clearTimeout(timer.current);window.removeEventListener('mouseup',end);marker.current?.remove();m.remove();map.current=null;};
  },[]);

  useEffect(()=>{
    const m=map.current;if(!m)return;
    if(freehand&&!locked){m.dragPan.disable();m.getCanvas().style.cursor='crosshair';}
    else {m.dragPan.enable();m.getCanvas().style.cursor=locked?'':'crosshair';}
    drawing.current=false;
  },[freehand,locked]);
  useEffect(()=>{const interval=setInterval(()=>setClock(Date.now()),1000);return()=>clearInterval(interval);},[]);
  useEffect(()=>{
    const m=map.current;if(!m||!ready)return;
    (m.getSource('draft') as maplibregl.GeoJSONSource).setData(line(path));
    (m.getSource('vertices') as maplibregl.GeoJSONSource).setData({type:'FeatureCollection',features:path.map((p,i)=>({type:'Feature',properties:{index:i},geometry:{type:'Point',coordinates:p}}))});
  },[path,ready]);
  useEffect(()=>{
    const m=map.current;if(!m||!ready)return;
    (m.getSource('zone') as maplibregl.GeoJSONSource).setData({type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[circle(HOME,radius)]}});
  },[radius,ready]);
  useEffect(()=>{if(ready){map.current?.setLayoutProperty('usual-line','visibility',showUsual?'visible':'none');map.current?.setLayoutProperty('usual-halo','visibility',showUsual?'visible':'none');}},[showUsual,ready]);
  useEffect(()=>{
    const m=map.current;if(!m||!ready)return;
    (m.getSource('travelled') as maplibregl.GeoJSONSource).setData(line(travelled));
    if(travelled.length){const p=travelled[travelled.length-1];if(!marker.current)marker.current=new maplibregl.Marker({color:'#db5b36'}).setLngLat(p).addTo(m);else marker.current.setLngLat(p);}
    else {marker.current?.remove();marker.current=null;}
  },[travelled,ready]);

  const detourStart = routeReading?.active ? routeReading.start : null;
  useEffect(() => {
    if (!ready || !map.current) return;
    const source = map.current.getSource('detour-start') as maplibregl.GeoJSONSource;
    source.setData({type:'FeatureCollection', features:detourStart ? [{
      type:'Feature', properties:{}, geometry:{type:'Point', coordinates:detourStart}
    }] : []});
  }, [ready, detourStart]);

  function reset(nextPath:Coordinate[]=[HOME]) {
    playing.current=false;generation.current++;request.current?.abort();if(timer.current)clearTimeout(timer.current);
    setRouteReading(null);run.current=null;busy.current=false;setMode('editing');setRisk(null);setPatient(null);setTravelled([]);setProgress({sent:0,total:0});setError('');setPath(nextPath);
  }
  async function api(url:string, options:RequestInit={}, signal?:AbortSignal) {
    const response=await fetch(`${API}${url}`,{...options,signal,cache:'no-store'});
    if(!response.ok)throw new Error(`Backend returned HTTP ${response.status}. Check that the API is running on ${API}.`);
    return response.json();
  }
  async function tick() {
    const current=run.current;
    if(!current||!playing.current||busy.current)return;
    busy.current=true;
    const controller=new AbortController();request.current=controller;
    try {
      const p=current.points[current.next];
      await api('/locations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({patient_id:current.patient,latitude:p[1],longitude:p[0],accuracy_m:current.accuracy,timestamp:new Date().toISOString(),scenario:'normal'})},controller.signal);
      if(current.generation!==generation.current)return;
      // The sample was accepted: never resend it if fetching the assessment fails.
      current.next++;
      setRouteReading(previous => assessRoutePoint(previous, p, current.accuracy, current.tolerance));
      setTravelled(current.points.slice(0,current.next));setProgress({sent:current.next,total:current.points.length});
      const assessment=await api(`/patients/${current.patient}/risk`,{},controller.signal) as Risk;
      if(current.generation!==generation.current)return;
      setRisk(assessment);setError('');
      if(current.next===current.points.length){playing.current=false;setMode('complete');}
    } catch(e) {
      if(current.generation===generation.current){playing.current=false;setMode('error');setError(e instanceof Error?e.message:'Cannot reach backend.');}
    } finally {
      if(current.generation===generation.current){busy.current=false;if(playing.current)timer.current=setTimeout(()=>void tick(),paceRef.current);}
    }
  }
  async function play() {
    if(mode==='paused'){playing.current=true;setMode('playing');void tick();return;}
    const points=sampleRoute(path);if(!points.length)return;
    reset(path);setMode('starting');
    const token=generation.current;
    const id=`sim_${crypto.randomUUID().replaceAll('-','')}`;
    const controller=new AbortController();request.current=controller;
    try {
      await api(`/patients/${id}/safe-zones`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({zones:[{name:'Playground safe zone',latitude:HOME[1],longitude:HOME[0],radius_m:radius}]})},controller.signal);
      if(token!==generation.current)return;
      run.current={patient:id,points,next:0,accuracy,tolerance,generation:token};setPatient(id);setProgress({sent:0,total:points.length});playing.current=true;setMode('playing');void tick();
    }catch(e){if(token===generation.current){setMode('error');setError(e instanceof Error?e.message:'Cannot reach backend.');}}
  }
  function pause(){playing.current=false;if(timer.current)clearTimeout(timer.current);setMode('paused');}
  function fit(){const bounds=new maplibregl.LngLatBounds();[...path,...circle(HOME,radius)].forEach(p=>bounds.extend(p));map.current?.fitBounds(bounds,{padding:65,maxZoom:16,duration:600});}
  const stale=risk && clock-new Date(risk.timestamp).getTime()>30000;
  const status=error?'Unavailable':stale?'Stale assessment':!risk?'Ready for a walk':risk.risk_level==='LOW'?'Inside safe zone':risk.risk_level==='REVIEW'?'Caregiver review suggested':'Location uncertain';
  return <div className="sim-layout"><section className="sim-map-card">
    <div className="sim-toolbar"><div className="sim-tools"><button disabled={locked} className={!freehand?'selected':''} onClick={()=>setFreehand(false)}>Click waypoints</button><button disabled={locked} className={freehand?'selected':''} onClick={()=>setFreehand(true)}>Freehand draw</button><button disabled={locked||path.length<2} onClick={()=>setPath(p=>p.slice(0,-1))}>Undo</button><button onClick={()=>reset()}>New drawing</button></div><button onClick={fit} disabled={!ready}>Fit route</button></div>
    <div className="sim-map-wrap"><div ref={host} className="sim-map" aria-label="Interactive route drawing map"/><div className="sim-map-hint">{locked?'Playback in progress · pan or zoom to explore':freehand?'Drag on the map to sketch a walk':'Click the map to add waypoints. Your walk starts at H.'}</div></div>
    {routeReading && <div className="sim-route-reading" aria-label="Latest received GPS reading">
      <strong role="status">{routeReading.status}</strong>
      <span>{Math.round(routeReading.distanceM)} m from usual route</span>
      <span>{status}</span>
      {routeReading.status === 'Checking detour' && <span>{routeReading.streak}/{CONFIRM_READINGS} readings beyond tolerance</span>}
      {routeReading.active && <span><b className="sim-detour-key">●</b> Detour start</span>}
      {routeReading.detours > 0 && <span>Confirmed detours: {routeReading.detours}</span>}
    </div>}
    <div className="sim-legend"><span><i className="usual"/>Usual route</span><span><i className="draft"/>Your drawing</span><span><i className="walked"/>GPS received</span><span><i className="zone"/>Safe zone</span></div>
    {mapError&&<p className="warning sim-map-warning">{mapError}</p>}
    <div className="sim-playbar"><div><strong>{Math.round(routeLength(path))} m</strong><span> · {path.length} waypoints{path.length===250?' (limit reached)':''}</span></div><div className="sim-tools"><button disabled={locked} onClick={()=>{reset([...USUAL_ROUTE]);}}>Try usual route</button><button disabled={locked} onClick={()=>reset([...DETOUR_ROUTE])}>Try a detour</button><button disabled={locked} onClick={()=>{reset([...EXIT_ROUTE]);}}>Try leaving zone</button></div></div>
    <p className="sim-footnote">The faded usual route is the demo’s Home → Park → Shop → Home walk. Paths are straight-line sketches, not walking directions.</p>
  </section><aside className="sim-controls">
    <section className="sim-control-card"><p className="eyebrow">01 · DESIGN YOUR WALK</p><label>Safe-zone radius <strong>{radius} m</strong><input aria-label="Safe-zone radius" type="range" min="100" max="600" step="25" value={radius} disabled={locked} onChange={e=>setRadius(Number(e.target.value))}/></label><label>Route tolerance <strong>{tolerance} m</strong><input aria-label="Route tolerance" type="range" min="15" max="100" step="5" value={tolerance} disabled={locked} onChange={e=>setTolerance(Number(e.target.value))}/></label><p className="sim-progress">A detour starts after {CONFIRM_READINGS} consecutive GPS readings clearly beyond this distance.</p><label>Reported GPS accuracy<select value={accuracy} disabled={locked} onChange={e=>setAccuracy(Number(e.target.value))}><option value={8}>8 m · clear signal</option><option value={50}>50 m · approximate</option><option value={150}>150 m · uncertain</option></select></label><label>Playback speed<select value={pace} onChange={e=>setPace(Number(e.target.value))}><option value={1000}>Slow · 1 point / second</option><option value={250}>Normal · 4 points / second</option><option value={80}>Fast · 12 points / second</option></select></label><label className="sim-check"><input type="checkbox" checked={showUsual} onChange={e=>setShowUsual(e.target.checked)}/>Show faded usual route</label>
    <button className="sim-primary" disabled={mode==='starting'||(mode!=='playing'&&sampleRoute(path).length===0)} onClick={()=>mode==='playing'?pause():void play()}>{mode==='starting'?'Preparing…':mode==='playing'?'Pause walk':mode==='paused'?'Resume walk':mode==='complete'?'Replay as new run':'Play my walk'}</button>
    <progress max={progress.total||1} value={progress.sent}/><p className="sim-progress">{mode==='complete'?'Walk complete':mode==='paused'?'Paused · current request may finish':mode==='playing'?'Sending simulated GPS':mode==='starting'?'Creating a fresh simulation':'Draw a route, then press play'}{progress.total>0?` · ${progress.sent}/${progress.total} points`:''}</p>
    </section><section className={`sim-control-card sim-result ${risk?.risk_level==='REVIEW'?'review':''}`} aria-live="polite"><p className="eyebrow">02 · SYSTEM RESPONSE</p><h2>{status}</h2>{error?<p role="alert" className="warning">{error} Start the backend, then press play to retry with a new run.</p>:<p>{risk?.reasons.join(' ')||'Play your drawing to see the backend assess each GPS reading.'}</p>}{risk?.crossing&&<p className="sim-event">Zone {risk.crossing} detected</p>}{risk&&<p className="muted">Last assessed {new Date(risk.timestamp).toLocaleTimeString()}</p>}<p className="muted">Caregiver alerts record confirmed safe-zone exits. Route feedback compares the walk with the purple line.</p></section>
    {patient&&<section className="sim-control-card"><AlertList key={patient} api={API} patient={patient}/></section>}
    <p className="sim-footnote">Each playback creates a separate synthetic patient. Accelerated timing is for demonstration, not realistic walking-speed analysis.</p>
  </aside></div>;
}
