// Demo configuration for the caregiver app. Replace the placeholders with
// real registered contacts and LINE Official Account IDs before any pilot.
import type { Lang } from './i18n';

export const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
export const PATIENT_ID = 'patient_001';
/** Timezone the patient lives in; outing times are entered and shown in it, wherever the caregiver is. */
export const PATIENT_TZ = process.env.NEXT_PUBLIC_PATIENT_TZ || 'Asia/Bangkok';
/** Who the companion page says set the outing up. */
export const CAREGIVER_NAME: Record<Lang, string> = { en: 'Sara', th: 'ซาร่า' };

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
  name: { en: 'Mum', th: 'แม่' } as L10n,
  fullName: { en: 'Margaret Allen', th: 'มาร์กาเร็ต อัลเลน' } as L10n,
  /** Tracker-only tier: Call Mum rings her own mobile. */
  phone: '[MUM_MOBILE]',
};

export type Contact = { id: string; initial: string; colour: string; name: L10n; role: L10n; phone: string };

export const CARE_CIRCLE: Contact[] = [
  { id: 'tom', initial: 'T', colour: '#5B6B8C', name: { en: 'Tom', th: 'ทอม' }, role: { en: 'Son · emergency contact', th: 'ลูกชาย · ผู้ติดต่อฉุกเฉิน' }, phone: '[TOM_PHONE]' },
  { id: 'priya', initial: 'P', colour: '#6E7F4E', name: { en: 'Priya', th: 'ปรียา' }, role: { en: 'Neighbour · emergency contact', th: 'เพื่อนบ้าน · ผู้ติดต่อฉุกเฉิน' }, phone: '[PRIYA_PHONE]' },
];

export const EMERGENCY_NUMBER = '[EMERGENCY_NUMBER]';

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
    { who: { en: 'You and Tom', th: 'คุณและทอม' }, when: { en: 'Straight away', th: 'ทันที' } },
    { who: { en: 'Everyone in the circle', th: 'ทุกคนในวงดูแล' }, when: { en: 'If no one responds within [5] min', th: 'หากไม่มีใครตอบรับภายใน [5] นาที' } },
  ] },
  { kind: 'signal', steps: [
    { who: { en: 'You', th: 'คุณ' }, when: { en: 'After [15] min with no reliable reading', th: 'เมื่อไม่มีข้อมูลที่เชื่อถือได้ [15] นาที' } },
    { who: { en: 'Tom', th: 'ทอม' }, when: { en: 'If still no signal after [30] min', th: 'หากยังไม่มีสัญญาณหลัง [30] นาที' } },
  ] },
  { kind: 'route', steps: [
    { who: { en: 'You', th: 'คุณ' }, when: { en: 'Once, when the detour starts. No one else.', th: 'ครั้งเดียวเมื่อเริ่มเบี่ยงเส้นทาง ไม่แจ้งผู้อื่น' } },
  ] },
];

/** tel: link, or null while the number is still a placeholder. */
export function telHref(phone: string): string | null {
  return /^\[.*\]$/.test(phone) ? null : `tel:${phone.replace(/[^\d+]/g, '')}`;
}
