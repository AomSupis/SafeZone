// Planned outings: types and pure helpers shared by the caregiver app and the companion page.
// No React and no runtime imports, so the node tests can load this file directly.

export type OutingPhase = 'upcoming' | 'starting' | 'at_destination' | 'travelling' | 'not_arrived' | 'overdue' | 'closed' | 'ended' | 'cancelled';
export type CheckinState = { due_at: string; status: 'waiting' | 'due' | 'missed' };
export type ResponseKind = 'ok' | 'need_help' | 'cannot_see' | 'arrived';

export type Outing = {
  id: string; title: string; place_name: string; latitude: number; longitude: number; radius_m: number;
  repeat: 'once' | 'weekly'; tz: string; companion_name: string; companion_token: string; companion_connected: boolean;
  checkin_interval_min: number; travel_min: number;
  occurrence_start: string; start: string; end: string; opens_at: string; closes_at: string;
  phase: OutingPhase; zone_open: boolean; travel_active: boolean; travel_until: string | null;
  checkin: CheckinState | null; help: 'need_help' | 'cannot_see' | null;
  last_response: { kind: ResponseKind; at: string } | null;
};

export type OutingInput = {
  title: string; place_name: string; latitude: number; longitude: number; radius_m: number;
  start: string; end: string; repeat: 'once' | 'weekly'; tz: string; companion_name: string;
  checkin_interval_min: number; travel_min: number;
};

/** Phases in which the outing is under way and belongs on the home screen. */
export const LIVE_PHASES: OutingPhase[] = ['starting', 'at_destination', 'travelling', 'not_arrived', 'overdue'];

export const currentOuting = (outings: Outing[]): Outing | null => outings.find((o) => LIVE_PHASES.includes(o.phase)) ?? null;

/** Outings still to come, soonest first. */
export const upcomingOutings = (outings: Outing[]): Outing[] =>
  outings.filter((o) => o.phase === 'upcoming').sort((a, b) => a.start.localeCompare(b.start));

export type OutingAlertKind = 'help' | 'overdue' | 'checkin' | 'late';
export type OutingAlertSpec = { kind: OutingAlertKind; key: string; since: string; outing: Outing };

/** Alerts an outing raises right now, most serious first. Keys change per occurrence so a dismissal sticks only to that one. */
export function outingAlertSpecs(outings: Outing[]): OutingAlertSpec[] {
  const out: OutingAlertSpec[] = [];
  for (const o of outings) {
    if (!LIVE_PHASES.includes(o.phase)) continue;
    if (o.help && o.last_response) out.push({ kind: 'help', key: `help-${o.id}-${o.last_response.at}`, since: o.last_response.at, outing: o });
    if (o.phase === 'not_arrived') out.push({ kind: 'late', key: `late-${o.id}-${o.occurrence_start}`, since: o.travel_until ?? o.start, outing: o });
    if (o.phase === 'overdue') out.push({ kind: 'overdue', key: `overdue-${o.id}-${o.occurrence_start}`, since: o.end, outing: o });
    if (o.checkin?.status === 'missed' && !o.help) out.push({ kind: 'checkin', key: `checkin-${o.id}-${o.checkin.due_at}`, since: o.checkin.due_at, outing: o });
  }
  const rank: Record<OutingAlertKind, number> = { help: 0, late: 1, overdue: 2, checkin: 3 };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind]);
}

function offsetMs(timestamp: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(timestamp));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - timestamp;
}

/** ISO instant for a wall-clock date ("2026-11-29") and time ("12:00") in the patient's timezone. */
export function zonedIso(date: string, time: string, tz: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let instant = guess - offsetMs(guess, tz);
  instant = guess - offsetMs(instant, tz);
  return new Date(instant).toISOString();
}

/** Wall-clock date ("2026-11-29") and time ("12:00") of an instant in `tz`, for filling form inputs. */
export function zonedParts(iso: string, tz: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}

export const fmtTime = (iso: string, lang: string, tz: string) =>
  new Date(iso).toLocaleTimeString(lang === 'th' ? 'th-TH' : 'en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz });

export const fmtDay = (iso: string, lang: string, tz: string) =>
  new Date(iso).toLocaleDateString(lang === 'th' ? 'th-TH' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz });

/** Name to call: the Care team member or emergency contact whose name matches the companion's. */
export function companionPhone(name: string, people: { name: string; phone: string }[]): string | null {
  const wanted = name.trim().toLowerCase();
  return wanted ? people.find((p) => p.name.trim().toLowerCase() === wanted)?.phone ?? null : null;
}
