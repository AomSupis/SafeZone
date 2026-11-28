'use client';
import { createContext, useContext } from 'react';
import type { Dict, Lang } from '../../lib/caregiver/i18n';
import type { EmergencyContact, Outing, OutingInput, Place, Snapshot, UiAlert, Zone } from '../../lib/caregiver/data';

export type Screen =
  | { name: 'home' } | { name: 'history' } | { name: 'call'; at: string } | { name: 'share' }
  | { name: 'alert'; key: string | null } | { name: 'settings' } | { name: 'who' }
  | { name: 'zones' } | { name: 'place' } | { name: 'contacts' } | { name: 'story' } | { name: 'care-reports' }
  | { name: 'outings' } | { name: 'outing'; id: string | null } | { name: 'health' } | { name: 'timeline' };

/** The signed-in demo profile, when the app runs inside the login flow (absent in the /demo console preview). */
export type Session = { name: string; logout: () => void };

export type Ctx = {
  t: Dict;
  lang: Lang;
  setLang: (l: Lang) => void;
  data: Snapshot;
  error: string;
  loaded: boolean;
  now: number;
  /** Act-now alerts only (`bellAlerts`): what the bell, the Home banner and the Home badge show. */
  alerts: UiAlert[];
  dismiss: (key: string) => void;
  acknowledge: (id: number) => Promise<void>;
  markFound: (incidentId: number, by: string) => Promise<void>;
  saveZones: (zones: Zone[]) => Promise<void>;
  savePlaces: (places: Place[]) => Promise<void>;
  saveContacts: (contacts: EmergencyContact[], helperNote: string) => Promise<void>;
  saveOuting: (id: string | null, input: OutingInput) => Promise<Outing>;
  outingEvent: (id: string, kind: 'ended' | 'extended' | 'cancelled' | 'departed', minutes?: number) => Promise<void>;
  askCompanion: (id: string) => Promise<{ delivered: boolean; companion_connected: boolean }>;
  session: Session | null;
  go: (s: Screen) => void;
  back: () => void;
};

export const AppContext = createContext<Ctx | null>(null);
export function useApp(): Ctx {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp outside CaregiverApp');
  return ctx;
}
