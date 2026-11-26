// Movement engine for the demo console. Pure functions, no React and no runtime imports,
// so the node tests can load this file directly.

export type Coord = [number, number]; // [longitude, latitude]
export type Mode = 'walk' | 'car';

/** Metres per second of demo time. */
export const MPS: Record<Mode, number> = { walk: 1.3, car: 8 };
/** The patient never jumps further than this between two readings, so a small zone is never skipped over. */
export const MAX_STEP_M = 100;

const R = 6371000;
const rad = (v: number) => (v * Math.PI) / 180;
const deg = (v: number) => (v * 180) / Math.PI;

export function metres(a: Coord, b: Coord): number {
  const h = Math.sin(rad(b[1] - a[1]) / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(rad(b[0] - a[0]) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function bearing(a: Coord, b: Coord): number {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export function offset(from: Coord, bearingDeg: number, distanceM: number): Coord {
  const lat = rad(from[1]), lon = rad(from[0]), brg = rad(bearingDeg), ang = distanceM / R;
  const lat2 = Math.asin(Math.sin(lat) * Math.cos(ang) + Math.cos(lat) * Math.sin(ang) * Math.cos(brg));
  const lon2 = lon + Math.atan2(Math.sin(brg) * Math.sin(ang) * Math.cos(lat), Math.cos(ang) - Math.sin(lat) * Math.sin(lat2));
  return [deg(lon2), deg(lat2)];
}

export type Track = { points: Coord[]; cumulative: number[]; total: number };

export function makeTrack(points: Coord[]): Track {
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1] + metres(points[i - 1], points[i]));
  return { points, cumulative, total: cumulative[cumulative.length - 1] ?? 0 };
}

export function pointAt(track: Track, along: number): Coord {
  const { points, cumulative, total } = track;
  if (points.length === 0) throw new Error('Empty track');
  if (along <= 0 || points.length === 1) return points[0];
  if (along >= total) return points[points.length - 1];
  let i = 1;
  while (cumulative[i] < along) i++;
  const span = cumulative[i] - cumulative[i - 1];
  const t = span > 0 ? (along - cumulative[i - 1]) / span : 0;
  return [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t];
}

/** How the loop should run at a given time multiplier: how often to send a reading and how far the patient moves each time. */
export type Plan = { intervalMs: number; demoSeconds: number; metres: number };

export function tickPlan(mode: Mode, multiplier: number): Plan | null {
  if (!(multiplier > 0)) return null; // time is frozen
  const perSecond = MPS[mode] * multiplier;
  const intervalMs = Math.min(1000, Math.max(200, Math.round((MAX_STEP_M / perSecond) * 1000)));
  return { intervalMs, demoSeconds: (intervalMs / 1000) * multiplier, metres: (perSecond * intervalMs) / 1000 };
}

/** idle: standing still. route: following the track. wander: heading off in a fixed direction. */
export type Walker =
  | { kind: 'idle'; position: Coord }
  | { kind: 'route'; position: Coord; track: Track; along: number }
  | { kind: 'wander'; position: Coord; heading: number };

export const idle = (position: Coord): Walker => ({ kind: 'idle', position });

export function startRoute(position: Coord, path: Coord[]): Walker {
  const track = makeTrack([position, ...path.filter((p, i) => i > 0 || metres(position, p) > 1)]);
  return track.total < 1 ? idle(position) : { kind: 'route', position, track, along: 0 };
}

export function startWander(position: Coord, heading: number): Walker {
  return { kind: 'wander', position, heading };
}

/** Move by `distanceM`. `arrived` is true on the step that reaches the end of the route. */
export function step(walker: Walker, distanceM: number): { walker: Walker; arrived: boolean } {
  if (walker.kind === 'idle') return { walker, arrived: false };
  if (walker.kind === 'wander') return { walker: { ...walker, position: offset(walker.position, walker.heading, distanceM) }, arrived: false };
  const along = Math.min(walker.track.total, walker.along + distanceM);
  const position = pointAt(walker.track, along);
  if (along >= walker.track.total) return { walker: idle(position), arrived: true };
  return { walker: { ...walker, along, position }, arrived: false };
}

/** Heading that leads away from `from`, perpendicular to the direction of `toward`, so a wander is clearly off route. */
export function awayHeading(from: Coord, toward: Coord): number {
  return (bearing(from, toward) + 90) % 360;
}

export const demoSecondsToHhmmss = (ms: number, tz: string): string =>
  new Date(ms).toLocaleTimeString('en-GB', { hourCycle: 'h23', timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit' });
