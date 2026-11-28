// Demo configuration for the caregiver app. Replace the placeholders with
// real registered contacts and LINE Official Account IDs before any pilot.
import type { Lang } from './i18n';

/** API base URL. Kept for older imports; new code should use lib/api.ts. */
export { API_BASE_URL as API } from '../api';
export const PATIENT_ID = 'patient_001';
/** Timezone the patient lives in; outing times are entered and shown in it, wherever the caregiver is. */
export const PATIENT_TZ = process.env.NEXT_PUBLIC_PATIENT_TZ || 'Asia/Bangkok';

/** SafeZone's own LINE Official Account Basic ID (e.g. "@123abcde"), used to build invite links. Set NEXT_PUBLIC_LINE_BASIC_ID. */
export const SAFEZONE_LINE_ID: string | null = process.env.NEXT_PUBLIC_LINE_BASIC_ID || null;
/** Who the companion page says set the outing up. */
export const CAREGIVER_NAME: Record<Lang, string> = { en: 'Nok', th: 'นก' };

/** A reading older than this is treated as a lost signal (demo: simulator posts every ~2 s). */
export const STALE_AFTER_S = 30;
/** In demo mode the console sends a reading every second or so, so a lost signal can be shown sooner. */
export const DEMO_STALE_AFTER_S = 8;
/** Metres beyond the usual route, after GPS accuracy, before a detour is considered. */
export const ROUTE_TOLERANCE_M = 60;
export const POLL_MS = 2000;

type L10n = Record<Lang, string>;

export const PERSON = {
  initial: 'M',
  /** What Nok calls her. Shown on the map screen. */
  name: { en: 'Mum', th: 'แม่' } as L10n,
  /** Shown where her details are kept, and sent when the family shares her location. */
  fullName: { en: 'Mrs Sai Sae-Lee', th: 'นางสาย แซ่ลี้' } as L10n,
  /** What the grandchildren and neighbours call her. */
  nickname: { en: 'Yai Sai', th: 'ยายสาย' } as L10n,
  /** Tracker-only tier: Call Mum rings her own mobile. */
  phone: '[MUM_MOBILE]',
};

export type Contact = { id: string; initial: string; colour: string; name: L10n; role: L10n; phone: string };

/** People who use this app alongside Nok (the person signed in). Nam lives with Mum and cares for her every day. */
export const CARE_CIRCLE: Contact[] = [
  { id: 'nam', initial: 'N', colour: '#5B6B8C', name: { en: 'Nam', th: 'น้ำ' }, role: { en: 'Sister · lives with Mum, daily carer', th: 'น้องสาว · อยู่กับแม่ ดูแลทุกวัน' }, phone: '[NAM_PHONE]' },
];

/** People who help on an outing but do not use the app. They only ever see LINE messages and one-tap pages. */
export const COMPANIONS: Contact[] = [
  { id: 'friend', initial: 'Y', colour: '#6E7F4E', name: { en: 'Yai Boon', th: 'ยายบุญ' }, role: { en: "Mum's friend · 15 minute walk away", th: 'เพื่อนของแม่ · เดิน 15 นาที' }, phone: '[FRIEND_PHONE]' },
  { id: 'nurse', initial: 'M', colour: '#2F6F7A', name: { en: 'Nurse Mali', th: 'พยาบาลมะลิ' }, role: { en: 'Community nurse', th: 'พยาบาลชุมชน' }, phone: '[NURSE_PHONE]' },
  { id: 'grandkids', initial: 'ห', colour: '#A3563C', name: { en: 'The grandchildren', th: 'หลานๆ' }, role: { en: 'Grandchildren', th: 'หลานๆ' }, phone: '[GRANDKIDS_PHONE]' },
];

/** Thailand's national emergency medical number. */
export const EMERGENCY_NUMBER = '1669';

/** LINE Official Accounts. basicId (e.g. "@abc1234") enables a prefilled message; null = not set up yet. */
export type OfficialAccount = { id: string; name: L10n; detail: L10n; basicId: string | null; best?: boolean };

export const OFFICIAL_ACCOUNTS: OfficialAccount[] = [
  { id: 'community', best: true, basicId: null, name: { en: '[Local community service]', th: '[หน่วยบริการชุมชนในพื้นที่]' }, detail: { en: 'Volunteers on call for this area', th: 'มีอาสาสมัครพร้อมในพื้นที่นี้' } },
  { id: 'police', basicId: null, name: { en: '[Nearest police station]', th: '[สถานีตำรวจใกล้ที่สุด]' }, detail: { en: 'Official account', th: 'บัญชีทางการ' } },
  { id: 'district', basicId: null, name: { en: '[District elderly-care desk]', th: '[ฝ่ายดูแลผู้สูงอายุของเขต]' }, detail: { en: 'Office hours only', th: 'เฉพาะเวลาทำการ' } },
];

/** Escalation plan. Values in [brackets] are placeholders the team has not agreed. */
export const ESCALATION: { kind: 'zone' | 'signal' | 'route'; steps: { who: L10n; when: L10n }[] }[] = [
  { kind: 'zone', steps: [
    { who: { en: 'You and Nam', th: 'คุณและน้ำ' }, when: { en: 'Straight away', th: 'ทันที' } },
    { who: { en: 'Everyone in the circle', th: 'ทุกคนในวงดูแล' }, when: { en: 'If no one responds within [5] min', th: 'หากไม่มีใครตอบรับภายใน [5] นาที' } },
  ] },
  { kind: 'signal', steps: [
    { who: { en: 'You', th: 'คุณ' }, when: { en: 'After [15] min with no reliable reading', th: 'เมื่อไม่มีข้อมูลที่เชื่อถือได้ [15] นาที' } },
    { who: { en: 'Nam', th: 'น้ำ' }, when: { en: 'If still no signal after [30] min', th: 'หากยังไม่มีสัญญาณหลัง [30] นาที' } },
  ] },
  { kind: 'route', steps: [
    { who: { en: 'You', th: 'คุณ' }, when: { en: 'Once, when the detour starts. No one else.', th: 'ครั้งเดียวเมื่อเริ่มเบี่ยงเส้นทาง ไม่แจ้งผู้อื่น' } },
  ] },
];

/** tel: link, or null while the number is still a placeholder. */
export function telHref(phone: string): string | null {
  return /^\[.*\]$/.test(phone) ? null : `tel:${phone.replace(/[^\d+]/g, '')}`;
}
