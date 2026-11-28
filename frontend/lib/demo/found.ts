/** B2: the demo console puts Mum Home when an incident goes to Found, so the walk stops and her heart rate rests. */
export type IncidentStatus = { id: number; status: string };

/**
 * Which incidents just went to Found. `seen` is the set of Found ids from the previous poll, or null on the first
 * poll (a baseline: opening the console late must not move her). Only ids that are Found right now are kept, so an
 * id reused after a demo reset still counts as new.
 */
export function newlyFound(seen: ReadonlySet<number> | null, incidents: readonly IncidentStatus[]): { fresh: number[]; seen: Set<number> } {
  const now = new Set(incidents.filter((i) => i.status === 'found').map((i) => i.id));
  return { fresh: seen === null ? [] : [...now].filter((id) => !seen.has(id)), seen: now };
}
