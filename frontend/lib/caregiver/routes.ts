// The caregiver app's screens as URLs, so the phone's Back gesture, a refresh and links from LINE all work.
// The app lives under /caregiver (/ is the welcome page that picks a role).
import type { Screen } from '../../components/caregiver/context';

export const BASE = '/caregiver';

const SIMPLE: Record<string, Screen['name']> = {
  '': 'home', timeline: 'timeline', story: 'story', share: 'share', settings: 'settings', outings: 'outings', health: 'health',
  'settings/care-team': 'who', 'settings/zones': 'zones', 'settings/places': 'place', 'settings/contacts': 'contacts',
};
const PATHS = Object.fromEntries(Object.entries(SIMPLE).map(([path, name]) => [name, path])) as Record<string, string>;
/** Older URLs (from before Timeline and Story) that may still be in LINE messages or bookmarks: they open the new screens. */
const OLD: Record<string, Screen['name']> = { history: 'timeline', updates: 'story', 'updates/reports': 'timeline' };

/** First path segments under /caregiver the app answers; anything else is a real 404. */
export const TOP_LEVEL = new Set(['timeline', 'story', 'share', 'settings', 'outings', 'alerts', 'call', 'health', 'history', 'updates']);

function inApp(s: Screen): string {
  switch (s.name) {
    case 'alert': return s.key ? `/alerts/${encodeURIComponent(s.key)}` : '/alerts';
    case 'outing': return `/outings/${s.id ? encodeURIComponent(s.id) : 'new'}`;
    case 'call': return `/call?at=${encodeURIComponent(s.at)}`;
    default: return PATHS[s.name] ? `/${PATHS[s.name]}` : '';
  }
}

export function screenToPath(s: Screen): string {
  return `${BASE}${inApp(s)}`;
}

/** The screen a URL shows, or null when the app has no such screen. */
export function pathToScreen(pathname: string, search = ''): Screen | null {
  let parts = pathname.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  if (parts[0] !== BASE.slice(1)) return null;
  parts = parts.slice(1);
  const path = parts.join('/');
  if (path in SIMPLE) return { name: SIMPLE[path] } as Screen;
  if (path in OLD) return { name: OLD[path] } as Screen;
  if (parts[0] === 'alerts' && parts.length <= 2) return { name: 'alert', key: parts[1] ?? null };
  if (parts[0] === 'outings' && parts.length === 2) return { name: 'outing', id: parts[1] === 'new' ? null : parts[1] };
  if (path === 'call') return { name: 'call', at: new URLSearchParams(search).get('at') ?? new Date().toISOString() };
  return null;
}

/** Screens that sit under this one, Home first. A deep link puts them in history so Back stays in the app. */
export function parentsOf(s: Screen): Screen[] {
  switch (s.name) {
    case 'home': return [];
    case 'outing': return [{ name: 'home' }, { name: 'outings' }];
    case 'outings': return [{ name: 'home' }];
    case 'who': case 'zones': case 'place': case 'contacts': return [{ name: 'home' }, { name: 'settings' }];
    default: return [{ name: 'home' }];
  }
}
