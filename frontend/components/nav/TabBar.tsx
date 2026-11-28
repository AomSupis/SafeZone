'use client';
// One bottom tab bar for the caregiver and patient apps. Props only: each app owns its own state (lib/tabs.ts).
// It is a normal block at the bottom of the app frame (sticky, never fixed), so it can never cover the map sheet, an alert or a form.
import type { ReactNode } from 'react';
import { TAB_BAR_LABEL, TAB_IDS, TAB_LABELS, type TabId, type TabLang } from '../../lib/tabs';

function Svg({ children }: { children: ReactNode }) {
  return <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>;
}

const ICONS: Record<TabId, ReactNode> = {
  home: <Svg><path d="M3 11l9-8 9 8" /><path d="M5 10v10h5v-6h4v6h5V10" /></Svg>,
  health: <Svg><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z" /></Svg>,
  updates: <Svg><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" /></Svg>,
  settings: <Svg><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></Svg>,
};

export default function TabBar({ lang, active, onSelect, badges }: {
  lang: TabLang;
  active: TabId;
  onSelect: (tab: TabId) => void;
  /** A count shown on a tab (Home: open alerts). The number is also spoken. */
  badges?: Partial<Record<TabId, number>>;
}) {
  const labels = TAB_LABELS[lang];
  const label = TAB_BAR_LABEL[lang];
  return <nav className="sz-tabbar" aria-label={label} lang={lang === 'th' ? 'th' : 'en-GB'}>
    <ul>
      {TAB_IDS.map((id) => {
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
