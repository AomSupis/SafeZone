export type Coordinate = [number, number]; // longitude, latitude
export const HOME: Coordinate = [99.5305, 14.019]; // HOME_AT in lib/caregiver/patient.ts (Mueang Kanchanaburi)
export const USUAL_ROUTE: Coordinate[] = [HOME, [99.52992, 14.0177], [99.53178, 14.0171], HOME];
export const EXIT_ROUTE: Coordinate[] = [HOME, [99.52992, 14.0177], [99.53473, 14.0217]];
const R = 6371000;
const rad = (v:number) => v*Math.PI/180;

export function distance(a:Coordinate, b:Coordinate):number {
  const h = Math.sin(rad(b[1]-a[1])/2)**2 + Math.cos(rad(a[1]))*Math.cos(rad(b[1]))*Math.sin(rad(b[0]-a[0])/2)**2;
  return 2*R*Math.asin(Math.sqrt(Math.min(1,h)));
}

export function routeLength(points:Coordinate[]):number {
  return points.slice(1).reduce((sum, point, i) => sum+distance(points[i],point),0);
}

// Uniform distance sampling avoids a burst of points at closely spaced drawing vertices.
export function sampleRoute(points:Coordinate[], spacing=12, maxSamples=300):Coordinate[] {
  if (spacing<=0 || !Number.isFinite(spacing) || maxSamples<2 || !Number.isInteger(maxSamples)) throw new Error('Invalid sampling settings');
  if (points.some(p=>!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || Math.abs(p[0])>180 || Math.abs(p[1])>90)) throw new Error('Invalid coordinate');
  if (points.length<2) return [];
  const lengths = points.slice(1).map((p,i)=>distance(points[i],p));
  const total = lengths.reduce((a,b)=>a+b,0);
  if (total<1) return [];
  const count = Math.min(maxSamples, Math.ceil(total/spacing)+1);
  const result:Coordinate[] = [];
  let segment=0, before=0;
  for (let i=0;i<count;i++) {
    const target=total*i/(count-1);
    while (segment<lengths.length-1 && before+lengths[segment]<target) {before+=lengths[segment];segment++;}
    const t=lengths[segment] ? (target-before)/lengths[segment] : 0;
    result.push([points[segment][0]+(points[segment+1][0]-points[segment][0])*t,
      points[segment][1]+(points[segment+1][1]-points[segment][1])*t]);
  }
  result[0]=[...points[0]];
  result[result.length-1]=[...points[points.length-1]];
  return result;
}

export function circle(center:Coordinate, radius:number):Coordinate[] {
  const lat=rad(center[1]), lon=rad(center[0]), angle=radius/R;
  return Array.from({length:97},(_,i)=>{
    const bearing=(i%96)*2*Math.PI/96;
    const y=Math.asin(Math.sin(lat)*Math.cos(angle)+Math.cos(lat)*Math.sin(angle)*Math.cos(bearing));
    const x=lon+Math.atan2(Math.sin(bearing)*Math.sin(angle)*Math.cos(lat),Math.cos(angle)-Math.sin(lat)*Math.sin(y));
    return [x*180/Math.PI,y*180/Math.PI];
  });
}

export const DETOUR_ROUTE: Coordinate[] = [HOME, [99.53101, 14.0207], USUAL_ROUTE[1], HOME];
export const CONFIRM_READINGS = 3;

// Use a local tangent plane to project onto each short route segment.
export function metresFromUsualRoute(point: Coordinate, route: Coordinate[] = USUAL_ROUTE): number {
  let nearest = Infinity;
  for (let i = 1; i < route.length; i++) {
    const start = route[i - 1];
    const end = route[i];
    const longitudeScale = Math.cos(rad(start[1]));
    const dx = (end[0] - start[0]) * longitudeScale;
    const dy = end[1] - start[1];
    const px = (point[0] - start[0]) * longitudeScale;
    const py = point[1] - start[1];
    const fraction = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
    const projection: Coordinate = [
      start[0] + fraction * (end[0] - start[0]),
      start[1] + fraction * dy,
    ];
    nearest = Math.min(nearest, distance(point, projection));
  }
  return nearest;
}

export type RouteReading = {
  status: 'On usual route' | 'Checking detour' | 'Away from usual route' | 'Route position uncertain';
  distanceM: number;
  streak: number;
  start: Coordinate | null;
  active: boolean;
  detours: number;
};

export function assessRoutePoint(previous: RouteReading | null, point: Coordinate, accuracy: number, tolerance: number, route: Coordinate[] = USUAL_ROUTE): RouteReading {
  const distanceM = metresFromUsualRoute(point, route);
  const detours = previous?.detours ?? 0;
  if (distanceM + accuracy <= tolerance) {
    return {status: 'On usual route', distanceM, streak: 0, start: null, active: false, detours};
  }
  const active = previous?.active ?? false;
  if (distanceM - accuracy <= tolerance) {
    return {status: 'Route position uncertain', distanceM, streak: 0,
      start: active ? previous!.start : null, active, detours};
  }
  const streak = (previous?.streak ?? 0) + 1;
  const confirmed = active || streak >= CONFIRM_READINGS;
  return {status: confirmed ? 'Away from usual route' : 'Checking detour',
    distanceM, streak, start: previous?.start ?? point, active: confirmed,
    detours: detours + Number(confirmed && !active)};
}
