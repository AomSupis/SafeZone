import type { Dict } from './i18n';
import type { UiAlert } from './data';

export type HomeBanner = { key: string; title: string; more: number };

/** The headline the alert screen uses for this alert, so the Home banner and the screen it opens agree. */
export function alertTitle(t: Dict, a: UiAlert): string {
  const name = a.outing?.companion_name ?? '';
  switch (a.kind) {
    case 'zone': return t.zoneTitle;
    case 'health': return t.healthTitle;
    case 'carehelp': return t.careHelpTitle;
    case 'fall': return t.fallTitle;
    case 'route': return t.routeTitle;
    case 'signal': return t.signalTitle;
    case 'help': return a.outing?.help === 'cannot_see' ? t.lostTitle(name) : t.helpTitle(name);
    case 'late': return t.lateTitle;
    case 'overdue': return t.overTitle;
    case 'checkin': return t.missTitle(name);
  }
}

/** The live-alert banner on caregiver Home: the first open alert (the one the bell opens), or nothing. */
export function homeBanner(t: Dict, alerts: readonly UiAlert[]): HomeBanner | null {
  const first = alerts[0];
  if (!first) return null;
  return { key: first.key, title: alertTitle(t, first), more: alerts.length - 1 };
}
