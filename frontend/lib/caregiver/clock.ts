// The app's idea of "now". Normally the wall clock. When the API runs in demo mode (SAFEZONE_DEMO=1)
// it can speed time up, so every screen reads time from here and stays in step with the server.
// No React and no runtime imports, so the node tests can load this file directly.

export type ClockInfo = { enabled: boolean; now: string; speed: number };

type Anchor = { demo: boolean; real: number; virtual: number; speed: number };
let anchor: Anchor = { demo: false, real: 0, virtual: 0, speed: 1 };

/** Current time in ms, on the demo clock when one is running. */
export function clockNow(realNow: number = Date.now()): number {
  return anchor.demo ? anchor.virtual + (realNow - anchor.real) * anchor.speed : realNow;
}

/** How many times faster than real time the clock runs (1 outside demo mode). */
export const clockSpeed = (): number => (anchor.demo ? anchor.speed : 1);

export const isDemoClock = (): boolean => anchor.demo;

/** Take a reading from GET /demo/clock. `realAt` is the browser time the reply was valid at (use the request midpoint). */
export function syncClock(info: ClockInfo | null, realAt: number = Date.now()): void {
  if (!info || !info.enabled) {
    anchor = { demo: false, real: 0, virtual: 0, speed: 1 };
    return;
  }
  anchor = { demo: true, real: realAt, virtual: new Date(info.now).getTime(), speed: info.speed };
}
