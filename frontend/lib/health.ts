// Health tab (Notion SZ-TASK-49): copy and pure helpers, shared by the caregiver screen and a future patient app.
// No React and no caregiver context, so the node tests and either app can load this file directly.
import type { HealthDay, HealthLive, HealthPortal, HealthPortalId } from './api';

export type HealthLang = 'en' | 'th';

/** How often the tab asks for a new heart-rate tick (real ms). The value itself moves on the demo clock. */
export const HEALTH_POLL_MS = 3000;
/** Heart-rate ticks kept for the little trend line. */
export const HR_TREND_MAX = 20;

export type Activity = HealthLive['activity'];
export type HrTick = { at: string; bpm: number };

const en = {
  title: 'Health',
  open: 'Health',
  back: 'Back to map',
  sampleBadge: 'Sample',
  sampleLabel: 'Sample data, not from a real device',
  intro: 'A preview of how health readings could sit next to her location. No watch is connected.',
  audience: 'For people living with memory or cognitive difficulties, including after a stroke or from medication side effects.',
  hrTitle: 'Heart rate',
  bpm: 'bpm',
  restingLine: (bpm: number) => `Resting usually about ${bpm} bpm`,
  activity: { resting: 'Resting', walking: 'Walking', wandering: 'Out of her zone' } as Record<Activity, string>,
  activityMoving: 'Out of her zone and moving',
  live: 'Updates every few seconds',
  hrWarnTitle: (threshold: number) => `Heart rate above ${threshold} bpm`,
  hrWarnBody: 'Sample data, not from a real device.',
  familyAlerted: 'Family alerted on LINE',
  familyAlertedMock: 'Family alerted on LINE (mock, nothing was sent)',
  thresholdLine: (threshold: number) => `Warning above ${threshold} bpm`,
  hrUnavailable: 'Live heart rate unavailable. Showing the sample week only.',
  stepsTitle: 'Steps',
  stepsToday: 'Today',
  stepsValue: (n: string) => `${n} steps`,
  sleepTitle: 'Sleep',
  sleepLast: 'Last night',
  sleepValue: (h: number, m: number) => (m ? `${h} h ${m} min` : `${h} h`),
  week: 'Last 7 days',
  trendLabel: 'Recent heart-rate readings',
  barsLabel: (title: string) => `${title}, last 7 days`,
  connectTitle: 'Connect a device',
  // Demo connection portals (backend/health_portals.py). A switch over sample data, never a vendor link.
  exportBadge: 'Export',
  portalConnected: 'Connected · sample data, not from a real device',
  portalNotConnected: 'Not connected',
  portalExport: 'Connected · from a Garmin personal data export',
  connect: 'Connect',
  disconnect: 'Disconnect',
  connectAria: (name: string) => `Connect ${name}`,
  disconnectAria: (name: string) => `Disconnect ${name}`,
  portalsNote: 'A demo switch. Connecting shows sample readings under that name. No watch account is linked.',
  portalDemoOnly: 'Available in the demo. Nothing was changed.',
  portalFailed: 'That did not change just now. Try again.',
  shownAs: (names: string) => `Shown as ${names} (demo)`,
  introConnected: (names: string) => `${names} connected for the demo. The readings below are sample data, not from a real device.`,
  introExport: 'Steps and sleep come from a Garmin personal data export. Heart rate is still sample data.',
  thresholdsNote: "Thresholds to be confirmed by the team's health lead",
  loading: 'Loading sample data…',
  failed: 'Cannot load the sample health data. Start the backend.',
  // Patient app ("My health" on the home screen).
  patientOpen: 'My health',
  patientOpenDesc: 'Heart rate, steps and sleep',
  patientIntro: 'Your heart rate, steps and sleep. This is sample data, not from your watch yet.',
  patientIntroConnected: (names: string) => `${names} connected for the demo. Your readings below are sample data, not from your watch.`,
  patientBack: 'Back',
  // Fall detection framework (item 6): honest about what is and is not real.
  fallTitle: 'Fall detection',
  fallBadge: 'Possible · not confirmed',
  fallBody: 'Some trackers may be able to detect a fall. This is not confirmed for any device SafeZone uses. In the demo, a fall can be simulated from the demo console; it alerts the care circle the same way as a heart-rate alert.',
};

export type HealthDict = typeof en;

const th: HealthDict = {
  title: 'สุขภาพ',
  open: 'สุขภาพ',
  back: 'กลับไปที่แผนที่',
  sampleBadge: 'ตัวอย่าง',
  sampleLabel: 'ข้อมูลตัวอย่าง ไม่ได้มาจากอุปกรณ์จริง',
  intro: 'ตัวอย่างการแสดงข้อมูลสุขภาพคู่กับตำแหน่งของแม่ ยังไม่ได้เชื่อมต่อนาฬิกา',
  audience: 'สำหรับผู้ที่มีปัญหาด้านความจำหรือการรับรู้ รวมถึงหลังโรคหลอดเลือดสมอง หรือจากผลข้างเคียงของยา',
  hrTitle: 'อัตราการเต้นของหัวใจ',
  bpm: 'ครั้ง/นาที',
  restingLine: (bpm) => `ขณะพักปกติราว ${bpm} ครั้ง/นาที`,
  activity: { resting: 'กำลังพัก', walking: 'กำลังเดิน', wandering: 'อยู่นอกเขต' },
  activityMoving: 'อยู่นอกเขตและกำลังเคลื่อนที่',
  live: 'อัปเดตทุกไม่กี่วินาที',
  hrWarnTitle: (threshold) => `หัวใจเต้นเกิน ${threshold} ครั้ง/นาที`,
  hrWarnBody: 'ข้อมูลตัวอย่าง ไม่ได้มาจากอุปกรณ์จริง',
  familyAlerted: 'แจ้งเตือนครอบครัวทาง LINE แล้ว',
  familyAlertedMock: 'แจ้งเตือนครอบครัวทาง LINE แล้ว (จำลอง ไม่ได้ส่งจริง)',
  thresholdLine: (threshold) => `เตือนเมื่อเกิน ${threshold} ครั้ง/นาที`,
  hrUnavailable: 'ไม่มีข้อมูลหัวใจแบบสด แสดงเฉพาะข้อมูลตัวอย่างรายสัปดาห์',
  stepsTitle: 'จำนวนก้าว',
  stepsToday: 'วันนี้',
  stepsValue: (n) => `${n} ก้าว`,
  sleepTitle: 'การนอน',
  sleepLast: 'เมื่อคืน',
  sleepValue: (h, m) => (m ? `${h} ชม. ${m} นาที` : `${h} ชม.`),
  week: '7 วันที่ผ่านมา',
  trendLabel: 'ค่าหัวใจล่าสุด',
  barsLabel: (title) => `${title} 7 วันที่ผ่านมา`,
  connectTitle: 'เชื่อมต่ออุปกรณ์',
  exportBadge: 'ไฟล์ส่งออก',
  portalConnected: 'เชื่อมต่อแล้ว · ข้อมูลตัวอย่าง ไม่ได้มาจากอุปกรณ์จริง',
  portalNotConnected: 'ยังไม่ได้เชื่อมต่อ',
  portalExport: 'เชื่อมต่อแล้ว · จากไฟล์ส่งออกข้อมูลส่วนตัวของ Garmin',
  connect: 'เชื่อมต่อ',
  disconnect: 'ยกเลิกการเชื่อมต่อ',
  connectAria: (name) => `เชื่อมต่อ ${name}`,
  disconnectAria: (name) => `ยกเลิกการเชื่อมต่อ ${name}`,
  portalsNote: 'สวิตช์สำหรับเดโม เมื่อเชื่อมต่อจะแสดงค่าตัวอย่างภายใต้ชื่อนั้น ไม่ได้ผูกกับบัญชีนาฬิกาจริง',
  portalDemoOnly: 'ใช้ได้ในโหมดเดโม ยังไม่มีการเปลี่ยนแปลง',
  portalFailed: 'ยังเปลี่ยนไม่ได้ในตอนนี้ ลองอีกครั้ง',
  shownAs: (names) => `แสดงในชื่อ ${names} (เดโม)`,
  introConnected: (names) => `เชื่อมต่อ ${names} สำหรับเดโมแล้ว ค่าด้านล่างเป็นข้อมูลตัวอย่าง ไม่ได้มาจากอุปกรณ์จริง`,
  introExport: 'ก้าวเดินและการนอนมาจากไฟล์ส่งออกข้อมูลส่วนตัวของ Garmin ส่วนอัตราการเต้นของหัวใจยังเป็นข้อมูลตัวอย่าง',
  thresholdsNote: 'เกณฑ์ต่าง ๆ รอผู้ดูแลด้านสุขภาพของทีมยืนยัน',
  loading: 'กำลังโหลดข้อมูลตัวอย่าง…',
  failed: 'โหลดข้อมูลสุขภาพตัวอย่างไม่ได้ กรุณาเปิด backend',
  patientOpen: 'สุขภาพของฉัน',
  patientOpenDesc: 'หัวใจ ก้าวเดิน และการนอน',
  patientIntro: 'อัตราการเต้นของหัวใจ ก้าวเดิน และการนอนของคุณ นี่เป็นข้อมูลตัวอย่าง ยังไม่ได้มาจากนาฬิกาของคุณ',
  patientIntroConnected: (names) => `เชื่อมต่อ ${names} สำหรับเดโมแล้ว ค่าของคุณด้านล่างเป็นข้อมูลตัวอย่าง ยังไม่ได้มาจากนาฬิกาของคุณ`,
  patientBack: 'กลับ',
  fallTitle: 'การตรวจจับการหกล้ม',
  fallBadge: 'อาจรองรับ · ยังไม่ยืนยัน',
  fallBody: 'อุปกรณ์ติดตามบางรุ่นอาจตรวจจับการหกล้มได้ แต่ยังไม่ได้ยืนยันสำหรับอุปกรณ์ที่ SafeZone ใช้ ในเดโมสามารถจำลองการหกล้มได้จากหน้าคอนโซลเดโม ระบบจะแจ้งคนในวงดูแลแบบเดียวกับการแจ้งเตือนอัตราการเต้นของหัวใจ',
};

export const HEALTH_DICTS: Record<HealthLang, HealthDict> = { en, th };

/** The warning shows only for a fresh, above-threshold sample reading. Hidden when the signal is stale. */
export function hrWarning(live: HealthLive | null, stale = false): boolean {
  return !!live && live.sample === true && live.heart_rate.above_threshold && !stale && !live.stale;
}

export function activityLabel(h: HealthDict, activity: Activity, moving: boolean): string {
  return activity === 'wandering' && moving ? h.activityMoving : h.activity[activity];
}

export function familyAlertLine(h: HealthDict, live: HealthLive | null): string | null {
  if (!live?.alert) return null;
  return live.alert.mock ? h.familyAlertedMock : h.familyAlerted;
}

/** Treat a live payload as stale the same way Home treats a lost GPS signal (`isStale(latest, now)`). */
export function liveIsStale(live: HealthLive | null, now: number, isStale: (timestamp: string, now: number) => boolean): boolean {
  if (!live) return false;
  if (live.stale) return true;
  return live.last_reading_at ? isStale(live.last_reading_at, now) : false;
}

/** Append a tick for the trend line. Same timestamp replaces the last tick; keeps the newest `max`. */
export function pushTick(ticks: readonly HrTick[], tick: HrTick, max: number = HR_TREND_MAX): HrTick[] {
  const last = ticks[ticks.length - 1];
  const next = last && last.at === tick.at ? [...ticks.slice(0, -1), tick] : [...ticks, tick];
  return next.slice(-max);
}

/** SVG polyline points for the trend, x from 0 to width, y inverted so higher bpm sits higher. */
export function trendPoints(ticks: readonly HrTick[], width: number, height: number, floor = 50, ceil = 140): string {
  if (!ticks.length) return '';
  const span = Math.max(1, ceil - floor);
  const step = ticks.length > 1 ? width / (ticks.length - 1) : 0;
  return ticks.map((t, i) => {
    const v = Math.min(ceil, Math.max(floor, t.bpm));
    const y = height - ((v - floor) / span) * height;
    return `${Math.round(i * step * 10) / 10},${Math.round(y * 10) / 10}`;
  }).join(' ');
}

/** Bar heights (0–100) for a 7-day metric, scaled to the week's maximum. */
export function weekBars(days: readonly HealthDay[], key: 'steps' | 'sleep_h'): number[] {
  const values = days.map((d) => d[key]);
  const top = Math.max(0, ...values);
  return values.map((v) => (top > 0 ? Math.round((v / top) * 100) : 0));
}

/** 6.5 -> { h: 6, m: 30 }. */
export function sleepParts(hours: number): { h: number; m: number } {
  const total = Math.round(Math.max(0, hours) * 60);
  return { h: Math.floor(total / 60), m: total % 60 };
}

export function formatSteps(n: number, lang: HealthLang): string {
  return new Intl.NumberFormat(lang === 'th' ? 'th-TH' : 'en-GB').format(Math.round(n));
}

/** Short weekday for a YYYY-MM-DD date, read as a calendar date (no timezone shift). */
export function weekday(date: string, lang: HealthLang): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Intl.DateTimeFormat(lang === 'th' ? 'th-TH' : 'en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

// ---- Demo connection portals (backend/health_portals.py) ------------------------------------------

export const PORTAL_IDS: readonly HealthPortalId[] = ['garmin', 'whoop', 'apple_watch'];
const PORTAL_NAMES: Record<HealthPortalId, string> = { garmin: 'Garmin', whoop: 'Whoop', apple_watch: 'Apple Watch' };

/** What the rows show before GET /health/portals answers, or if it fails: every portal a sample switch, not connected. */
export function defaultPortals(): HealthPortal[] {
  return PORTAL_IDS.map((id) => ({ id, name: PORTAL_NAMES[id], state: 'disconnected', connected_at: null,
    source: 'sample', demo: true, label: 'Sample data, not from a real device', switchable: true }));
}

/** The portal list in the fixed order, falling back to the defaults for anything missing. */
export function portalList(portals: readonly HealthPortal[] | null | undefined): HealthPortal[] {
  const byId = new Map((portals ?? []).map((p) => [p.id, p]));
  return defaultPortals().map((d) => byId.get(d.id) ?? d);
}

/** What tapping the row's button does. A real Garmin export is set on the server, so it has no switch. */
export function portalAction(portal: HealthPortal | undefined): 'connect' | 'disconnect' | null {
  if (!portal || !portal.switchable) return null;
  return portal.state === 'connected' ? 'disconnect' : 'connect';
}

export type PortalRow = {
  id: HealthPortalId;
  name: string;
  connected: boolean;
  /** One status line: connected (sample, or a Garmin export) or not connected. */
  status: string;
  action: 'connect' | 'disconnect' | null;
  actionLabel: string | null;
  ariaLabel: string | null;
};

export function portalRows(h: HealthDict, portals: readonly HealthPortal[] | null | undefined): PortalRow[] {
  return portalList(portals).map((p) => {
    const connected = p.state === 'connected';
    const action = portalAction(p);
    return {
      id: p.id, name: p.name, connected,
      status: p.source === 'export' ? h.portalExport : connected ? h.portalConnected : h.portalNotConnected,
      action,
      actionLabel: action === 'connect' ? h.connect : action === 'disconnect' ? h.disconnect : null,
      ariaLabel: action === 'connect' ? h.connectAria(p.name) : action === 'disconnect' ? h.disconnectAria(p.name) : null,
    };
  });
}

/** Sample portals switched on for the demo (a Garmin export is not one of them). */
export function demoConnected(portals: readonly HealthPortal[] | null | undefined): HealthPortal[] {
  return portalList(portals).filter((p) => p.source === 'sample' && p.state === 'connected');
}

export function joinNames(names: readonly string[], lang: HealthLang): string {
  return new Intl.ListFormat(lang === 'th' ? 'th' : 'en-GB', { type: 'conjunction' }).format(names);
}

/** The line above the cards: a preview when nothing is connected, else which demo sources the sample is shown as. */
export function healthIntro(h: HealthDict, lang: HealthLang, portals: readonly HealthPortal[] | null | undefined, who: 'caregiver' | 'patient'): string {
  if (portalList(portals).some((p) => p.source === 'export' && p.state === 'connected')) return h.introExport;
  const on = demoConnected(portals);
  if (!on.length) return who === 'patient' ? h.patientIntro : h.intro;
  const names = joinNames(on.map((p) => p.name), lang);
  return who === 'patient' ? h.patientIntroConnected(names) : h.introConnected(names);
}

/** Extra words on the sample tag once a demo source is connected, e.g. "Shown as Whoop (demo)". */
export function shownAsLine(h: HealthDict, lang: HealthLang, portals: readonly HealthPortal[] | null | undefined): string | null {
  const on = demoConnected(portals);
  return on.length ? h.shownAs(joinNames(on.map((p) => p.name), lang)) : null;
}

export type PortalNote = 'demo_only' | 'failed';

/** A failed toggle: 404 means demo mode is off (calm note), anything else is a quiet try-again. */
export function portalNote(status: number): PortalNote {
  return status === 404 ? 'demo_only' : 'failed';
}

export function portalNoteText(h: HealthDict, note: PortalNote | null | undefined): string | null {
  if (!note) return null;
  return note === 'demo_only' ? h.portalDemoOnly : h.portalFailed;
}
