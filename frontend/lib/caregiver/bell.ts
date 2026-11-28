// The bell is the act-now inbox: the alerts that need the caregiver to do something.
// No React and no runtime imports, so the node tests can load this file directly.
import type { Incident } from '../api';
import type { AlertKind, ApiAlert, UiAlert } from './data';
import type { OutingAlertSpec } from './outings';

/**
 * Which kinds belong in the bell, the Home banner and the Home tab badge. A detour or an old fix
 * is not a call to act: those stay on the status chip (and the Timeline). Typed per kind so a new
 * kind has to be placed on one side or the other.
 */
const ACT_NOW: Record<AlertKind, boolean> = {
  zone: true, health: true, carehelp: true, fall: true,
  // Outing companion: needs help or can't see her, has not arrived, stayed past the end, missed a check-in.
  help: true, late: true, overdue: true, checkin: true,
  route: false, signal: false,
};

export const isActNow = (a: Pick<UiAlert, 'kind'>): boolean => ACT_NOW[a.kind];

/** The act-now alerts, in the order given (most serious first). */
export const bellAlerts = (alerts: readonly UiAlert[]): UiAlert[] => alerts.filter(isActNow);


/** When help is attached to an open incident whose original alert is already acknowledged, there is no new
 *  care_help alert row (a location can only carry one alert). Surface that attach in the bell from the step. */
export function attachedHelpAlert(
  alerts: readonly ApiAlert[],
  incidents: readonly Incident[],
  dismissed: ReadonlySet<string> = new Set(),
): UiAlert | null {
  const open = incidents.find((i) => i.status === 'open');
  if (!open) return null;
  const help = open.steps.find((s) => s.kind === 'care_help');
  if (!help) return null;
  if (alerts.some((a) => a.kind === 'care_help' && !a.acknowledged_at)) return null;
  const origin = alerts.find((a) => a.id === open.alert_id);
  if (origin && !origin.acknowledged_at) return null;
  const key = `carehelp-incident-${open.id}`;
  if (dismissed.has(key)) return null;
  return { kind: 'carehelp', key, since: help.at };
}

/** The oldest unacknowledged API alert (zone exit, heart rate, care help or a simulated fall), or nothing once it is acknowledged or Found. */
export function pendingApiAlert(alerts: readonly ApiAlert[]): UiAlert | null {
  const pending = alerts.find((a) => !a.acknowledged_at);
  if (!pending) return null;
  const health = pending.kind === 'heart_rate' || pending.message.startsWith('Sample heart-rate alert');
  const kind: AlertKind = pending.kind === 'care_help' ? 'carehelp' : pending.kind === 'fall_detected' ? 'fall' : health ? 'health' : 'zone';
  return { kind, key: `${kind}-${pending.id}`, since: pending.timestamp, apiAlert: pending };
}

/** Outing alerts the caregiver has not marked handled. */
export const outingAlerts = (specs: readonly OutingAlertSpec[], dismissed: ReadonlySet<string>): UiAlert[] =>
  specs.filter((s) => !dismissed.has(s.key)).map((s): UiAlert => ({ kind: s.kind, key: s.key, since: s.since, outing: s.outing }));
