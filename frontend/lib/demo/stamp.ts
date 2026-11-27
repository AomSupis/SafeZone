// Reading timestamps for the demo console. No React and no runtime imports, so node tests can load it.

/** The API rejects readings stamped more than this far ahead of its clock (backend B1 guard). */
export const API_MAX_AHEAD_MS = 5 * 60_000;

/** Next reading time: the demo clock, but always after the previous reading so the API never sees them out of order. */
export const nextStamp = (now: number, last: number): number => Math.max(now, last + 1);
