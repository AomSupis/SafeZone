// Bottom tab bar: the pure state logic shared by the caregiver and patient apps. No React and no imports, so node can test it.
//
// The two apps have different bars:
//   Caregiver: Home · Timeline · Story · Health · Settings
//     Home = the live map, alerts and outings, Timeline = what happened (places, alerts, shared chat summaries),
//     Story = the shared photo-and-text feed, Health = Mum's health, Settings = zones, contacts, language, log out.
//   Patient:   Home · Story · Health · Settings
//     Home = the companion, Story = the same shared feed, Health = My health, Settings = language and log out.
// The patient has no Timeline tab: PatientTabId leaves it out, so the patient bar cannot render it.
// Story runs on the `checkins` API; the routes and tables keep that name.

export type CaregiverTabId = 'home' | 'timeline' | 'story' | 'health' | 'settings';
export type PatientTabId = Exclude<CaregiverTabId, 'timeline'>;
/** Any tab in either app (the caregiver's set is the superset). */
export type TabId = CaregiverTabId | PatientTabId;
export type TabLang = 'en' | 'th';

export const CAREGIVER_TAB_IDS: readonly CaregiverTabId[] = ['home', 'timeline', 'story', 'health', 'settings'];
export const PATIENT_TAB_IDS: readonly PatientTabId[] = ['home', 'story', 'health', 'settings'];

export const TAB_LABELS: Record<TabLang, Record<TabId, string>> = {
  en: { home: 'Home', timeline: 'Timeline', story: 'Story', health: 'Health', settings: 'Settings' },
  th: { home: 'หน้าหลัก', timeline: 'ไทม์ไลน์', story: 'เรื่องราว', health: 'สุขภาพ', settings: 'ตั้งค่า' },
};
export const TAB_BAR_LABEL: Record<TabLang, string> = { en: 'Main navigation', th: 'เมนูหลัก' };

export const isCaregiverTabId = (value: unknown): value is CaregiverTabId => typeof value === 'string' && (CAREGIVER_TAB_IDS as readonly string[]).includes(value);
export const isPatientTabId = (value: unknown): value is PatientTabId => typeof value === 'string' && (PATIENT_TAB_IDS as readonly string[]).includes(value);

// ---- Caregiver app: a stack of screens -------------------------------------------------------------

/** The tab a caregiver screen belongs to (which tab is highlighted while it is open). */
export function caregiverTab(screen: string): CaregiverTabId {
  switch (screen) {
    case 'timeline': return 'timeline'; // place events, alerts and shared conversations all live inside it
    case 'story': case 'checkins': return 'story'; // `checkins` is the old name of the Story screen
    case 'health': return 'health';
    case 'outings': case 'outing': return 'home';
    case 'settings': case 'share': case 'who': case 'zones': case 'place': case 'contacts': return 'settings';
    default: return 'home'; // home, call, alert and anything new (Share lives under Settings)
  }
}

/** The screen a tab opens. Every caregiver tab's root screen has the tab's own name. */
export function caregiverRoot(tab: CaregiverTabId): CaregiverTabId {
  return tab;
}

/** The stack after tapping a tab: that tab's root screen alone. Tapping the tab you are already on, at its root, changes nothing. */
export function caregiverSelect<S extends { name: string }>(stack: readonly S[], tab: CaregiverTabId, root: (name: string) => S): readonly S[] {
  const top = stack[stack.length - 1];
  const name = caregiverRoot(tab);
  if (stack.length === 1 && top?.name === name) return stack;
  return [root(name)];
}

// ---- Patient app: one tab plus an optional full-screen conversation -------------------------------

export type PatientState = { tab: PatientTabId; conversation: boolean };
export const PATIENT_START: PatientState = { tab: 'home', conversation: false };

/** Tapping a tab always leaves the conversation and shows that tab. */
export function patientSelect(state: PatientState, tab: PatientTabId): PatientState {
  return state.tab === tab && !state.conversation ? state : { tab, conversation: false };
}
export const patientTalk = (state: PatientState): PatientState => (state.conversation ? state : { tab: 'home', conversation: true });
export const patientLeaveConversation = (state: PatientState): PatientState => (state.conversation ? { ...state, conversation: false } : state);

/** The highlighted tab for the patient: the conversation belongs to Home. */
export const patientActiveTab = (state: PatientState): PatientTabId => (state.conversation ? 'home' : state.tab);

/** The patient's voice conversation is a focused full-screen task, like a phone call, so the bar steps aside. Everything else shows it. */
export const patientBarVisible = (state: PatientState): boolean => !state.conversation;
