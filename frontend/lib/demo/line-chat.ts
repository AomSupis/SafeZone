// The demo console's simulated phones: LINE messages from GET /demo/line/chat, and the caregiver's notifications.
// No React and no runtime imports, so the node tests can load this file directly.

export type LineAction = { type: string; label: string; displayText?: string; data?: string };
export type LineMessage =
  | { type: 'text'; text: string }
  | { type: 'template'; altText: string; template: { type: string; text: string; actions: LineAction[] } };

/** One message SafeZone's Official Account sent ('bot') or received ('user'). side: whose phone it is on. */
export type LogEntry = {
  id: number; at: string; side: 'companion' | 'family'; who: string; direction: 'bot' | 'user';
  outing_id: string | null; token: string | null; message: LineMessage;
};

/** A card button's tap: the action and the outing it belongs to, from its postback data (a=<action>&t=<token>). */
export function buttonTap(action: LineAction): { action: string; token: string } | null {
  if (action.type !== 'postback' || !action.data) return null;
  const q = new URLSearchParams(action.data);
  const a = q.get('a'); const t = q.get('t');
  return a && t ? { action: a, token: t } : null;
}

/** The text a message shows in a notification or a chat preview. */
export const previewText = (m: LineMessage): string => (m.type === 'text' ? m.text : m.template.text.split('\n')[0]);

/** Companions who have a LINE chat, most recent first. */
export function companions(log: readonly LogEntry[]): string[] {
  const seen: string[] = [];
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (e.side === 'companion' && e.who && !seen.includes(e.who)) seen.push(e.who);
  }
  return seen;
}

/** Notifications on the caregiver's phone. app: which app's icon it carries and opens. */
export type Notice = { id: string; app: 'safezone' | 'line'; title: string; body: string; at: number; alertKey?: string };

/** The caregiver's notifications now: open SafeZone alerts and LINE notices to the family, newest first. */
export function caregiverNotices(
  alerts: readonly { key: string; since: string }[], title: (a: { key: string; since: string }) => string, log: readonly LogEntry[],
): Notice[] {
  const fromApp: Notice[] = alerts.map((a) => ({ id: `sz:${a.key}`, app: 'safezone', title: 'SafeZone', body: title(a), at: Date.parse(a.since) || 0, alertKey: a.key }));
  const fromLine: Notice[] = log.filter((e) => e.side === 'family' && e.direction === 'bot')
    .map((e) => ({ id: `line:${e.id}`, app: 'line', title: 'SafeZone (LINE)', body: previewText(e.message), at: Date.parse(e.at) || 0 }));
  return [...fromApp, ...fromLine].sort((a, b) => b.at - a.at);
}

/** Where the SafeZone app opens on the phone: the caregiver app, at one alert when a notification is tapped. */
export const appUrl = (alertKey?: string): string =>
  alertKey ? `/caregiver/alerts/${encodeURIComponent(alertKey)}?preview=1` : '/caregiver?preview=1';
