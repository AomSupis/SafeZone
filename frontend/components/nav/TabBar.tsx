'use client';
// One bottom tab bar for the caregiver and patient apps. Props only: each app owns its own state (lib/tabs.ts).
// It is a normal block at the bottom of the app frame (sticky, never fixed), so it can never cover the map sheet, an alert or a form.
// Each app passes its own tab list (CAREGIVER_TAB_IDS or PATIENT_TAB_IDS); the types tie `active` and `onSelect` to that list.
import type { ReactNode } from 'react';
import { TAB_BAR_LABEL, TAB_LABELS, type TabId, type TabLang } from '../../lib/tabs';

function Svg({ children }: { children: ReactNode }) {
  return <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>;
}

const ICONS: Record<TabId, ReactNode> = {
  home: <Svg><path d="M3 11l9-8 9 8" /><path d="M5 10v10h5v-6h4v6h5V10" /></Svg>,
  health: <Svg><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z" /></Svg>,
  timeline: <Svg><circle cx="5" cy="5" r="2" /><circle cx="5" cy="12" r="2" /><circle cx="5" cy="19" r="2" /><path d="M5 7v3M5 14v3M10 5h11M10 12h8M10 19h11" /></Svg>,
  story: <Svg><rect x="6" y="3" width="15" height="14" rx="2.5" /><circle cx="11" cy="8" r="1.5" /><path d="M21 13l-4-4-7 7" /><path d="M3 7v11a3 3 0 0 0 3 3h11" /></Svg>,
  settings: <Svg><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></Svg>,
};

export default function TabBar<T extends TabId>({ lang, tabs, active, onSelect, badges }: {
  lang: TabLang;
  /** The role's tabs, in bar order. */
  tabs: readonly T[];
  active: T;
  onSelect: (tab: T) => void;
  /** A count shown on a tab (Home: open alerts). The number is also spoken. */
  badges?: Partial<Record<T, number>>;
}) {
  const labels = TAB_LABELS[lang];
  const label = TAB_BAR_LABEL[lang];
  return <nav className="sz-tabbar" aria-label={label} lang={lang === 'th' ? 'th' : 'en-GB'}>
    <ul data-count={tabs.length}>
      {tabs.map((id) => {
        const isActive = id === active;
        const count = badges?.[id] ?? 0;
        return <li key={id}>
          <button type="button" className={`sz-tab${isActive ? ' is-active' : ''}`} aria-current={isActive ? 'page' : undefined} onClick={() => onSelect(id)}>
            <span className="sz-tab-icon">{ICONS[id]}{count > 0 && <span className="sz-tab-badge" aria-hidden="true">{count > 9 ? '9+' : count}</span>}</span>
            <span className="sz-tab-label">{labels[id]}</span>
            {count > 0 && <span className="sz-tab-sr">{` (${count})`}</span>}
          </button>
        </li>;
      })}
    </ul>
  </nav>;
}
