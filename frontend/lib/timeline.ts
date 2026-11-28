// Caregiver Timeline: the shapes GET /patients/{id}/timeline returns, the All / Alerts / Chats chips,
// day labels in the patient's timezone, and the EN/TH copy for each row.
// No React and no runtime imports, so the node tests can load this file directly.
import type { Topic } from './companion';

export type TimelineFilter = 'all' | 'alerts' | 'chats';
export const TIMELINE_FILTERS: readonly TimelineFilter[] = ['all', 'alerts', 'chats'];

export type TimelineKind = 'zone_exit' | 'zone_entry' | 'signal_gap' | 'alert' | 'incident' | 'checkin' | 'chat';
/** open: still needs someone (it is also in the bell) · handled: acknowledged or dealt with · found: closed by Found. */
export type TimelineState = 'open' | 'handled' | 'found';
export type OutingEvent = 'departed' | 'arrived' | 'ok' | 'need_help' | 'cannot_see' | 'ended' | 'cancelled' | 'missed' | 'late' | 'overdue';

export type TimelinePayload = {
  // Places
  zone?: string | null; location_id?: number; latitude?: number; longitude?: number; minutes?: number; resumed_at?: string;
  // Alerts and the ladder
  alert_id?: number | null; alert_kind?: 'heart_rate' | 'care_help' | 'fall_detected' | 'detour'; distance_m?: number; ended_at?: string | null; incident_id?: number | null;
  step?: 'call' | 'reply' | 'found' | 'health' | 'care_help' | 'fall'; by?: string | null; mock?: boolean;
  // Outings
  outing_id?: string; outing_title?: string; place_name?: string; companion_name?: string; event?: OutingEvent; by_gps?: boolean; due_at?: string;
  // Shared conversations: a summary only, never the transcript
  report_id?: string; name?: string; topics?: Topic[]; patient_turns?: number; transcript_shared?: boolean; reviewed?: boolean;
};

export type TimelineItem = {
  id: string; at: string; day: string; kind: TimelineKind; title: string; detail: string;
  state: TimelineState | null; payload: TimelinePayload;
};
export type TimelineDay = { date: string; items: TimelineItem[] };
export type TimelineResponse = { patient_id: string; timezone: string; filter: TimelineFilter; days: TimelineDay[]; next_before: string | null };

export type TLang = 'en' | 'th';

export const TIMELINE_WORDS = {
  en: {
    title: 'Timeline', intro: 'What happened, day by day: places, alerts and the conversations she chose to share.',
    chipsLabel: 'Show', chips: { all: 'All', alerts: 'Alerts', chats: 'Chats' } as Record<TimelineFilter, string>,
    today: 'Today', yesterday: 'Yesterday', loading: 'Loading the timeline…', failed: 'Could not load the timeline.', retry: 'Try again',
    more: 'Show earlier', loadingMore: 'Loading…',
    empty: { all: 'Nothing on the timeline yet.', alerts: 'No places or alerts yet.', chats: 'No shared conversations yet. She can choose to share a summary after a chat.' } as Record<TimelineFilter, string>,
    state: { open: 'Open', handled: 'Handled', found: 'Found' } as Record<TimelineState, string>,
    openAlert: 'Open alert', showChat: 'Show conversation', showSummary: 'About this summary', hide: 'Hide',
    summaryOnly: 'Only the summary was shared. The full conversation is private.',
    chatLoading: 'Loading conversation…', chatFailed: 'Could not load the conversation.',
    markRead: 'Mark as read', read: 'Read', readFailed: 'Could not save. Try again.',
    companion: 'Companion', mock: 'Demo: nothing was sent',
  },
  th: {
    title: 'ไทม์ไลน์', intro: 'เกิดอะไรขึ้นบ้างในแต่ละวัน: สถานที่ การแจ้งเตือน และบทสนทนาที่แม่เลือกแบ่งปัน',
    chipsLabel: 'แสดง', chips: { all: 'ทั้งหมด', alerts: 'การแจ้งเตือน', chats: 'บทสนทนา' } as Record<TimelineFilter, string>,
    today: 'วันนี้', yesterday: 'เมื่อวาน', loading: 'กำลังโหลดไทม์ไลน์…', failed: 'โหลดไทม์ไลน์ไม่ได้', retry: 'ลองอีกครั้ง',
    more: 'ดูก่อนหน้านี้', loadingMore: 'กำลังโหลด…',
    empty: { all: 'ยังไม่มีรายการในไทม์ไลน์', alerts: 'ยังไม่มีสถานที่หรือการแจ้งเตือน', chats: 'ยังไม่มีบทสนทนาที่แบ่งปัน แม่เลือกแบ่งปันสรุปหลังคุยได้' } as Record<TimelineFilter, string>,
    state: { open: 'ยังเปิดอยู่', handled: 'จัดการแล้ว', found: 'พบตัวแล้ว' } as Record<TimelineState, string>,
    openAlert: 'เปิดการแจ้งเตือน', showChat: 'ดูบทสนทนา', showSummary: 'เกี่ยวกับสรุปนี้', hide: 'ซ่อน',
    summaryOnly: 'แบ่งปันเฉพาะสรุป บทสนทนาฉบับเต็มยังเป็นส่วนตัว',
    chatLoading: 'กำลังโหลดบทสนทนา…', chatFailed: 'โหลดบทสนทนาไม่ได้',
    markRead: 'ทำเครื่องหมายว่าอ่านแล้ว', read: 'อ่านแล้ว', readFailed: 'บันทึกไม่ได้ ลองอีกครั้ง',
    companion: 'ผู้ไปด้วย', mock: 'โหมดสาธิต: ไม่ได้ส่งจริง',
  },
};

// ---- Chips --------------------------------------------------------------------------------------

/** All shows everything, Alerts everything except chats, Chats only the shared conversation summaries. */
export const matchesChip = (item: Pick<TimelineItem, 'kind'>, chip: TimelineFilter): boolean =>
  chip === 'all' || (chip === 'chats') === (item.kind === 'chat');

/** The days with only the chip's rows; days left empty are dropped. */
export function filterDays(days: readonly TimelineDay[], chip: TimelineFilter): TimelineDay[] {
  return days.map((d) => ({ ...d, items: d.items.filter((i) => matchesChip(i, chip)) })).filter((d) => d.items.length > 0);
}

/** Add an earlier page under the days already shown. A day split across two pages becomes one day; a repeated row is kept once. */
export function appendDays(shown: readonly TimelineDay[], earlier: readonly TimelineDay[]): TimelineDay[] {
  const out = shown.map((d) => ({ ...d, items: [...d.items] }));
  const seen = new Set(out.flatMap((d) => d.items.map((i) => i.id)));
  for (const day of earlier) {
    const items = day.items.filter((i) => !seen.has(i.id));
    if (!items.length) continue;
    const last = out[out.length - 1];
    if (last?.date === day.date) last.items.push(...items);
    else out.push({ date: day.date, items });
  }
  return out;
}

// ---- Days and times (always in the patient's timezone) -----------------------------------------

/** "2026-11-28": the calendar day of an instant in `tz`. */
export const localDay = (iso: string | number, tz: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

function previousDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Header for a day group: Today, Yesterday, or the date in the UI language. `today` is localDay(now, patient tz). */
export function dayLabel(date: string, today: string, lang: TLang): string {
  if (date === today) return TIMELINE_WORDS[lang].today;
  if (date === previousDay(today)) return TIMELINE_WORDS[lang].yesterday;
  // The date is already the patient's calendar day; format it at noon UTC so no timezone can move it.
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(lang === 'th' ? 'th-TH' : 'en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
}

export const timeLabel = (iso: string, lang: TLang, tz: string): string =>
  new Date(iso).toLocaleTimeString(lang === 'th' ? 'th-TH' : 'en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz });

// ---- Row copy -----------------------------------------------------------------------------------

const TOPIC_PHRASE: Record<TLang, Record<Topic, string>> = {
  en: { sleep: 'rest and sleep', food: 'food and drink', mood: 'feelings', plans: 'daily life', support: 'support' },
  th: { sleep: 'การพักผ่อนและการนอน', food: 'อาหารและเครื่องดื่ม', mood: 'ความรู้สึก', plans: 'ชีวิตประจำวัน', support: 'ความช่วยเหลือ' },
};

/** The chat row's one summary line, from the shared topics only (the backend's `detail` is the English one). */
export function chatSummary(item: Pick<TimelineItem, 'payload'>, lang: TLang): string {
  const { name = '', topics = [], patient_turns: n = 0 } = item.payload;
  const phrases = topics.map((t) => TOPIC_PHRASE[lang][t]);
  if (lang === 'th') {
    const listed = phrases.length > 1 ? `${phrases.slice(0, -1).join(' ')} และ${phrases[phrases.length - 1]}` : phrases[0];
    return listed ? `${name} เล่าเรื่อง${listed} · ${n} คำตอบ` : `${name} แวะทักทายสั้น ๆ · ${n} คำตอบ`;
  }
  const listed = phrases.length > 1 ? `${phrases.slice(0, -1).join(', ')} and ${phrases[phrases.length - 1]}` : phrases[0];
  const replies = `${n} ${n === 1 ? 'reply' : 'replies'}`;
  return listed ? `${name} talked about ${listed} · ${replies}` : `${name} had a short check-in · ${replies}`;
}

/** What tapping a chat row shows: the transcript only when she shared it, otherwise the summary-only note. */
export const chatExpand = (item: Pick<TimelineItem, 'payload'>): 'transcript' | 'summary' =>
  item.payload.transcript_shared === true ? 'transcript' : 'summary';

/** Whether the caregiver has read this shared chat: the server says so, or they marked it read since the last refresh. */
export const chatRead = (item: Pick<TimelineItem, 'payload'>, readIds: ReadonlySet<string>): boolean =>
  item.payload.reviewed === true || (!!item.payload.report_id && readIds.has(item.payload.report_id));

type Name = (name: string) => string;

/** Title and detail for a non-chat row in the UI language. `name` localises place and companion names. */
export function rowCopy(item: TimelineItem, lang: TLang, name: Name = (s) => s): { title: string; detail: string } {
  const th = lang === 'th';
  const p = item.payload;
  const zone = p.zone ? name(p.zone) : '';
  const who = p.companion_name ? name(p.companion_name) : TIMELINE_WORDS[lang].companion;
  const outing = [p.outing_title ? name(p.outing_title) : '', p.place_name ? name(p.place_name) : ''].filter(Boolean).join(' · ');
  const mock = p.mock ? TIMELINE_WORDS[lang].mock : '';
  switch (item.kind) {
    case 'zone_exit': return { title: th ? 'ออกนอกเขตปลอดภัย' : 'Left the safe zone', detail: zone && (th ? `ใกล้${zone}` : `Near ${zone}`) };
    case 'zone_entry': return { title: th ? 'กลับเข้าเขตปลอดภัย' : 'Back in a safe zone', detail: zone };
    case 'signal_gap': {
      const m = p.minutes ?? 1;
      return { title: th ? `ไม่มีสัญญาณ ${m} นาที` : `No signal for ${m} min`, detail: th ? 'ช่วงนี้ตำแหน่งอาจไม่เป็นปัจจุบัน' : 'Her location may be out of date for this time' };
    }
    case 'alert': if (p.alert_kind === 'detour') {
      const m = p.distance_m ? Math.round(p.distance_m) : 0;
      const away = m ? (th ? `ห่างจากเส้นทางปกติสูงสุดประมาณ ${m} ม.` : `Up to about ${m} m from her usual route.`) : '';
      const back = p.ended_at ? (th ? ' กลับเข้าเส้นทางแล้ว' : ' Back on her usual route.') : (th ? ' ยังอยู่นอกเส้นทาง' : ' Still off her usual route.');
      return { title: th ? 'ออกนอกเส้นทางปกติ' : 'Off her usual route', detail: (away + back).trim() };
    } else if (p.alert_kind === 'fall_detected') {
      return { title: th ? 'อาจมีการหกล้ม (จำลอง)' : 'Possible fall (simulated)', detail: th ? 'ความสามารถที่อุปกรณ์ติดตามอาจมี ยังไม่ได้ยืนยัน' : 'A possible tracker capability, not confirmed' };
    } else return p.alert_kind === 'care_help'
      ? { title: th ? 'ขอความช่วยเหลือผ่านเพื่อนผู้ช่วยดูแล' : 'Asked for help in the care companion', detail: th ? 'คำพูดของแม่เป็นส่วนตัว เว้นแต่แม่เลือกแบ่งปัน' : 'Her words stay private unless she shares them' }
      : { title: th ? 'แจ้งเตือนอัตราการเต้นของหัวใจ (ข้อมูลตัวอย่าง)' : 'Heart-rate alert (sample)', detail: th ? 'ไม่ได้มาจากอุปกรณ์จริง' : 'Not from a real device' };
    case 'incident': {
      const by = p.by ? name(p.by) : '';
      switch (p.step) {
        case 'call': return { title: th ? 'โทรอัตโนมัติถึงผู้ติดต่อคนแรก' : 'Automated call to the first contact', detail: mock };
        case 'reply': return { title: by === 'dashboard' ? (th ? 'รับทราบในแอปแล้ว' : 'Acknowledged in the app') : th ? `${by} ตอบกลับแล้ว` : `${by} replied`, detail: '' };
        case 'found': return { title: th ? `พบตัวแล้ว · ปิดโดย ${by}` : `Found · closed by ${by}`, detail: '' };
        case 'health': return { title: th ? 'เพิ่มการแจ้งเตือนอัตราการเต้นของหัวใจ (ข้อมูลตัวอย่าง)' : 'Heart-rate alert added (sample)', detail: mock };
        case 'fall': return { title: th ? 'เพิ่มการแจ้งเตือนอาจหกล้ม (จำลอง)' : 'Possible fall added (simulated)', detail: mock };
        default: return { title: th ? 'ขอความช่วยเหลือผ่านเพื่อนผู้ช่วยดูแล' : 'Asked for help in the care companion', detail: mock };
      }
    }
    case 'checkin': {
      const titles: Record<OutingEvent, [string, string]> = {
        departed: [`${who} set off`, `${who} ออกเดินทางแล้ว`],
        arrived: [p.by_gps ? 'Arrived (seen by GPS)' : `${who}: arrived`, p.by_gps ? 'ถึงที่หมายแล้ว (ตาม GPS)' : `${who}: ถึงที่หมายแล้ว`],
        ok: [`${who}: all OK`, `${who}: ทุกอย่างเรียบร้อย`],
        need_help: [`${who} needs help`, `${who} ต้องการความช่วยเหลือ`],
        cannot_see: [`${who} can't see her`, `${who} มองไม่เห็นแม่`],
        ended: ['Home safely', 'กลับถึงบ้านแล้ว'],
        cancelled: ['Outing cancelled', 'ยกเลิกการออกไปข้างนอกแล้ว'],
        missed: ['Missed check-in', 'ไม่ได้เช็กอินตามเวลา'],
        late: ['Has not arrived yet', 'ยังไม่ถึงที่หมาย'],
        overdue: ['Not back by the planned end', 'ยังไม่กลับตามเวลาที่วางแผนไว้'],
      };
      const pair = p.event ? titles[p.event] : undefined;
      return { title: pair ? pair[th ? 1 : 0] : item.title, detail: outing };
    }
    default: return { title: item.title, detail: item.detail };
  }
}

/** Dot colour on the vertical line (existing .cg-tl-* classes): red only while something is still open. */
export function rowTone(item: Pick<TimelineItem, 'kind' | 'state'>): 'brand' | 'outside' | 'gap' | 'detour' {
  if (item.state === 'open') return 'outside';
  if (item.kind === 'signal_gap') return 'gap';
  return item.kind === 'chat' ? 'detour' : 'brand';
}

const OUTING_ALERT_PREFIX: Partial<Record<OutingEvent, string>> = { need_help: 'help', cannot_see: 'help', missed: 'checkin', late: 'late', overdue: 'overdue' };

/**
 * The bell key of the open alert this row is about, if that alert is still in the bell. Only open act-now rows
 * link to the alert screen; handled and found rows are read-only history.
 */
export function openAlertKey(item: TimelineItem, bellKeys: readonly string[]): string | null {
  if (item.state !== 'open') return null;
  const p = item.payload;
  let key: string | null = null;
  if (item.kind === 'zone_exit' && p.alert_id != null) key = `zone-${p.alert_id}`;
  else if (item.kind === 'alert' && p.alert_id != null) key = `${p.alert_kind === 'care_help' ? 'carehelp' : p.alert_kind === 'fall_detected' ? 'fall' : 'health'}-${p.alert_id}`;
  if (key) return bellKeys.includes(key) ? key : null;
  if (item.kind === 'checkin' && p.outing_id && p.event) {
    const prefix = OUTING_ALERT_PREFIX[p.event];
    if (!prefix) return null;
    return bellKeys.find((k) => k.startsWith(`${prefix}-${p.outing_id}-`)) ?? null;
  }
  return null;
}


// ---- Route detours ----------------------------------------------------------------------------------
// The backend stores no detour event (the usual route is demo data in the app), so the app derives them from the
// live history, as the Home banner does. They are Alerts-type rows and never go to the bell.

export type RouteStepLike = { at: string; active: boolean; distanceM: number };

/** One Alerts-type row per run of off-route readings. A run that is over says when she was back. */
export function detourRows(steps: readonly RouteStepLike[], tz: string): TimelineItem[] {
  const out: TimelineItem[] = [];
  let run: { at: string; max: number } | null = null;
  const close = (endedAt: string | null) => {
    if (!run) return;
    out.push({
      id: `detour-${run.at}`, at: run.at, day: localDay(run.at, tz), kind: 'alert', title: 'Off her usual route',
      detail: '', state: null, payload: { alert_kind: 'detour', distance_m: run.max, ended_at: endedAt },
    });
    run = null;
  };
  for (const step of steps) {
    if (step.active) run = run ? { at: run.at, max: Math.max(run.max, step.distanceM) } : { at: step.at, max: step.distanceM };
    else close(step.at);
  }
  close(null);
  return out;
}

/** Add derived rows to the days already loaded, newest first. Rows older than the oldest loaded page wait for it. */
export function mergeDetours(days: readonly TimelineDay[], rows: readonly TimelineItem[], hasMore: boolean): TimelineDay[] {
  const oldest = days.flatMap((d) => d.items).reduce<number | null>((m, i) => (m === null || Date.parse(i.at) < m ? Date.parse(i.at) : m), null);
  const known = new Set(days.flatMap((d) => d.items.map((i) => i.id)));
  const out = days.map((d) => ({ ...d, items: [...d.items] }));
  for (const row of rows) {
    if (known.has(row.id) || (hasMore && oldest !== null && Date.parse(row.at) < oldest)) continue;
    let day = out.find((d) => d.date === row.day);
    if (!day) { day = { date: row.day, items: [] }; out.push(day); }
    day.items.push(row);
  }
  for (const d of out) d.items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}
