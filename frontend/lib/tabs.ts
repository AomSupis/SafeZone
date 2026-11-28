// Bottom tab bar: the pure state logic shared by the caregiver and patient apps. No React and no imports, so node can test it.
//
// Both apps use the same four tabs: Home, Health, Updates, Settings.
//   Caregiver: Home = the live map and alerts, Health = Mum's health, Updates = the shared photo feed, Settings = zones, outings, contacts, language, log out.
//   Patient:   Home = the companion, Health = My health, Updates = the shared photo feed, Settings = language and log out.
// The set fits both, so the bar looks and behaves the same in each.

export type TabId = 'home' | 'health' | 'updates' | 'settings';
export type TabLang = 'en' | 'th';

export const TAB_IDS: readonly TabId[] = ['home', 'health', 'updates', 'settings'];

export const TAB_LABELS: Record<TabLang, Record<TabId, string>> = {
  en: { home: 'Home', health: 'Health', updates: 'Updates', settings: 'Settings' },
  th: { home: 'หน้าหลัก', health: 'สุขภาพ', updates: 'อัปเดต', settings: 'ตั้งค่า' },
};
export const TAB_BAR_LABEL: Record<TabLang, string> = { en: 'Main navigation', th: 'เมนูหลัก' };

export const isTabId = (value: unknown): value is TabId => typeof value === 'string' && (TAB_IDS as readonly string[]).includes(value);

// ---- Caregiver app: a stack of screens -------------------------------------------------------------

/** The tab a caregiver screen belongs to (which tab is highlighted while it is open). */
export function caregiverTab(screen: string): TabId {
  switch (screen) {
    case 'health': return 'health';
    case 'checkins': return 'updates';
    case 'settings': case 'who': case 'zones': case 'place': case 'contacts': case 'outings': case 'outing': return 'settings';
    default: return 'home'; // home, history, call, share, alert, care-reports and anything new
  }
}

/** The screen a tab opens. */
export function caregiverRoot(tab: TabId): 'home' | 'health' | 'checkins' | 'settings' {
  return tab === 'updates' ? 'checkins' : tab;
}

/** The stack after tapping a tab: that tab's root screen alone. Tapping the tab you are already on, at its root, changes nothing. */
export function caregiverSelect<S extends { name: string }>(stack: readonly S[], tab: TabId, root: (name: string) => S): readonly S[] {
  const top = stack[stack.length - 1];
  const name = caregiverRoot(tab);
  if (stack.length === 1 && top?.name === name) return stack;
  return [root(name)];
}

// ---- Patient app: one tab plus an optional full-screen conversation -------------------------------

export type PatientState = { tab: TabId; conversation: boolean };
export const PATIENT_START: PatientState = { tab: 'home', conversation: false };

/** Tapping a tab always leaves the conversation and shows that tab. */
export function patientSelect(state: PatientState, tab: TabId): PatientState {
  return state.tab === tab && !state.conversation ? state : { tab, conversation: false };
}
export const patientTalk = (state: PatientState): PatientState => (state.conversation ? state : { tab: 'home', conversation: true });
export const patientLeaveConversation = (state: PatientState): PatientState => (state.conversation ? { ...state, conversation: false } : state);

/** The highlighted tab for the patient: the conversation belongs to Home. */
export const patientActiveTab = (state: PatientState): TabId => (state.conversation ? 'home' : state.tab);

/** The patient's voice conversation is a focused full-screen task, like a phone call, so the bar steps aside. Everything else shows it. */
export const patientBarVisible = (state: PatientState): boolean => !state.conversation;
