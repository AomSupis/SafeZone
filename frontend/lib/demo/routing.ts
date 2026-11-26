// Road routes for the demo map. Tries free public routing servers and falls back to a straight line,
// so the demo still works offline. No API key needed.
import type { Coord, Mode } from './engine';

export type RouteResult = { path: Coord[]; source: 'road' | 'straight' };

const ENDPOINT: Record<Mode, string> = {
  walk: 'https://routing.openstreetmap.de/routed-foot/route/v1/foot',
  car: 'https://router.project-osrm.org/route/v1/driving',
};

export async function fetchRoute(from: Coord, to: Coord, mode: Mode, timeoutMs = 5000): Promise<RouteResult> {
  const straight: RouteResult = { path: [from, to], source: 'straight' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `${ENDPOINT[mode]}/${from[0]},${from[1]};${to[0]},${to[1]}?overview=full&geometries=geojson`;
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return straight;
    const body = (await response.json()) as { routes?: { geometry?: { coordinates?: Coord[] } }[] };
    const path = body.routes?.[0]?.geometry?.coordinates;
    if (!path || path.length < 2) return straight;
    return { path: [from, ...path.map((p): Coord => [p[0], p[1]]), to], source: 'road' };
  } catch {
    return straight;
  } finally {
    clearTimeout(timer);
  }
}
