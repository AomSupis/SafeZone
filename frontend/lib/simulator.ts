export type Coordinate = [number, number]; // longitude, latitude
export const HOME: Coordinate = [-0.1278, 51.5074];
export const USUAL_ROUTE: Coordinate[] = [HOME, [-0.1287, 51.5061], [-0.1258, 51.5055], HOME];
export const EXIT_ROUTE: Coordinate[] = [HOME, [-0.1287, 51.5061], [-0.1212, 51.5101]];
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
