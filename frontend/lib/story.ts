// Story: the shared photo-and-words journal for the care circle (the checkins API, kept under that name).
// EN/TH copy, the upload caps, day groups in the patient's timezone, and "look back to a day".
// No React and no runtime imports, so the node tests can load this file directly.

export type StoryLang = 'en' | 'th';
export type StoryRole = 'patient' | 'caregiver';
export type StoryComment = { id: number; author_name: string; author_role: StoryRole; text: string; created_at: string };
export type StoryMedia = { id: string; mime: string; size: number };
export type StoryPost = StoryComment & { media: StoryMedia[]; comments: StoryComment[] };
export type StoryDay<P extends { created_at: string } = StoryPost> = { date: string; posts: P[] };

// ---- Upload caps (the same as backend/checkins.py: MAX_FILES, MAX_FILE_BYTES, MAX_TOTAL_BYTES, matches_media) -----

export const MAX_FILES = 4;
export const MAX_BYTES = 25 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 100 * 1024 * 1024;
export const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime';

export type FileProblem = 'countError' | 'sizeError' | 'emptyFile' | 'typeError';

/** Why this set of files cannot be shared, or null when it can. Checked in the same order the feed always has. */
export function fileProblem(files: readonly { size: number; type: string }[]): FileProblem | null {
  if (files.length > MAX_FILES) return 'countError';
  if (files.some((f) => f.size > MAX_BYTES) || files.reduce((sum, f) => sum + f.size, 0) > MAX_TOTAL_BYTES) return 'sizeError';
  if (files.some((f) => f.size === 0)) return 'emptyFile';
  if (files.some((f) => !ACCEPT.split(',').includes(f.type))) return 'typeError';
  return null;
}

// ---- Copy ----------------------------------------------------------------------------------------

export const STORY_WORDS = {
  en: {
    title: 'Story', back: 'Back', eyebrow: 'LITTLE MOMENTS, SHARED', intro: 'A photo, a few words, a moment together.',
    shared: 'Only your care circle can see this', patient: 'Receiving care', caregiverRole: 'Caregiver', caregiver: 'caregiver',
    compose: 'A few words for this moment', placeholder: 'How is your day going?', add: 'Add a photo or video',
    limits: 'Up to 4 photos or videos · 25 MB each · JPG, PNG, WebP, GIF, MP4, WebM or MOV',
    remove: 'Remove this photo or video', publish: 'Share a moment', posting: 'Sharing…', cancel: 'Stop sharing',
    emptyTitle: 'Your first shared moment', empty: 'Say hello, share a photo or a short video. You and your family can both add to this story.',
    loading: 'Loading your story…', refreshError: 'Could not refresh your story. Please check your connection.', retry: 'Try again',
    uploadError: 'Could not share this moment. Your words are still here. Please try again.', commentError: 'Could not send your reply. Please try again.',
    sizeError: 'Each photo or video must be 25 MB or smaller.', typeError: 'Please choose a supported photo or video format.', countError: 'You can add up to 4 photos or videos to one moment.',
    emptyError: 'Write a few words or add a photo or video first.', emptyFile: 'This file is empty. Please choose another.',
    reply: 'Reply', replies: 'Replies', hideReplies: 'Hide replies', commentLabel: 'Write a reply', commentHint: 'Leave a little reply…', send: 'Send', sending: 'Sending…',
    more: 'Show earlier moments', moreLoading: 'Loading…', saved: 'Your moment is shared.', commentSaved: 'Reply sent.',
    note: 'Demo · Photos and words are saved on this computer. Both of you share the same demo care circle.',
    photo: 'Photo from this moment', video: 'Video from this moment',
    today: 'Today', yesterday: 'Yesterday', lookBack: 'Look back', pickDay: 'Go to a day', looking: 'Looking back…',
    nearest: 'Nothing was shared that day. Here is the closest earlier moment.', none: 'Nothing was shared on or before that day.',
  },
  th: {
    title: 'เรื่องราว', back: 'กลับ', eyebrow: 'แบ่งปันช่วงเวลาเล็ก ๆ ของเรา', intro: 'หนึ่งภาพ ข้อความสั้น ๆ และช่วงเวลาที่ได้ใกล้กัน',
    shared: 'เห็นได้เฉพาะคนในครอบครัวที่ดูแลกัน', patient: 'ผู้รับการดูแล', caregiverRole: 'ผู้ดูแล', caregiver: 'ผู้ดูแล',
    compose: 'ข้อความสั้น ๆ สำหรับช่วงเวลานี้', placeholder: 'วันนี้เป็นอย่างไรบ้าง?', add: 'เพิ่มรูปภาพหรือวิดีโอ',
    limits: 'สูงสุด 4 รูปหรือวิดีโอ · ไฟล์ละไม่เกิน 25 MB · JPG, PNG, WebP, GIF, MP4, WebM หรือ MOV',
    remove: 'นำรูปหรือวิดีโอนี้ออก', publish: 'แบ่งปันช่วงเวลานี้', posting: 'กำลังแบ่งปัน…', cancel: 'หยุดการแบ่งปัน',
    emptyTitle: 'เริ่มแบ่งปันช่วงเวลาแรก', empty: 'ทักทาย แบ่งปันรูปภาพ หรือวิดีโอสั้น ๆ ทั้งคุณและครอบครัวร่วมเล่าเรื่องราวนี้ได้',
    loading: 'กำลังโหลดเรื่องราวของคุณ…', refreshError: 'โหลดเรื่องราวไม่ได้ กรุณาตรวจสอบการเชื่อมต่อ', retry: 'ลองอีกครั้ง',
    uploadError: 'แบ่งปันช่วงเวลานี้ไม่สำเร็จ ข้อความของคุณยังอยู่ กรุณาลองอีกครั้ง', commentError: 'ส่งคำตอบไม่สำเร็จ กรุณาลองอีกครั้ง',
    sizeError: 'รูปหรือวิดีโอแต่ละไฟล์ต้องมีขนาดไม่เกิน 25 MB', typeError: 'กรุณาเลือกรูปภาพหรือวิดีโอในรูปแบบที่รองรับ', countError: 'เพิ่มรูปหรือวิดีโอได้สูงสุด 4 ไฟล์ต่อหนึ่งช่วงเวลา',
    emptyError: 'กรุณาเขียนข้อความสั้น ๆ หรือเพิ่มรูปภาพหรือวิดีโอก่อน', emptyFile: 'ไฟล์นี้ว่างเปล่า กรุณาเลือกไฟล์อื่น',
    reply: 'ตอบกลับ', replies: 'ข้อความตอบกลับ', hideReplies: 'ซ่อนข้อความตอบกลับ', commentLabel: 'เขียนคำตอบ', commentHint: 'ส่งข้อความสั้น ๆ ถึงกัน…', send: 'ส่ง', sending: 'กำลังส่ง…',
    more: 'ดูช่วงเวลาก่อนหน้า', moreLoading: 'กำลังโหลด…', saved: 'แบ่งปันช่วงเวลานี้แล้ว', commentSaved: 'ส่งคำตอบแล้ว',
    note: 'โหมดสาธิต · รูปภาพและข้อความบันทึกในคอมพิวเตอร์เครื่องนี้ ทั้งสองฝ่ายใช้กลุ่มผู้ดูแลจำลองเดียวกัน',
    photo: 'ภาพจากช่วงเวลานี้', video: 'วิดีโอจากช่วงเวลานี้',
    today: 'วันนี้', yesterday: 'เมื่อวาน', lookBack: 'ย้อนดู', pickDay: 'ไปยังวันที่', looking: 'กำลังย้อนดู…',
    nearest: 'วันนั้นไม่มีการแบ่งปัน นี่คือช่วงเวลาที่ใกล้ที่สุดก่อนหน้านั้น', none: 'ไม่มีการแบ่งปันในวันนั้นหรือก่อนหน้านั้น',
  },
};
export type StoryWords = typeof STORY_WORDS.en;

/** "Sai" for the person receiving care, "Nok · caregiver" for family: shown quietly above the photo. */
export const authorLine = (post: Pick<StoryComment, 'author_name' | 'author_role'>, lang: StoryLang): string =>
  post.author_role === 'caregiver' ? `${post.author_name} · ${STORY_WORDS[lang].caregiver}` : post.author_name;

/** The quiet replies toggle. Never a number: Reply when there are none yet, Replies when there are, Hide replies when open. */
export function replyLabel(count: number, open: boolean, lang: StoryLang): string {
  const w = STORY_WORDS[lang];
  return open ? w.hideReplies : count > 0 ? w.replies : w.reply;
}

// ---- Days (always the patient's calendar day, never the browser's) -----------------------------

/** "2026-11-28": the calendar day of an instant in `tz`. */
export const localDay = (iso: string | number, tz: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

function previousDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Day header: Today, Yesterday, or "Thu 26 Nov" / "พฤ. 26 พ.ย.". `today` is localDay(now, patient tz). */
export function storyDayLabel(date: string, today: string, lang: StoryLang): string {
  if (date === today) return STORY_WORDS[lang].today;
  if (date === previousDay(today)) return STORY_WORDS[lang].yesterday;
  // `date` is already the patient's calendar day; format it at noon UTC so no timezone can move it.
  const sameYear = date.slice(0, 4) === today.slice(0, 4);
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(lang === 'th' ? 'th-TH' : 'en-GB',
    { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** "09:40" in the patient's timezone. */
export const storyTime = (iso: string, lang: StoryLang, tz: string): string =>
  new Date(iso).toLocaleTimeString(lang === 'th' ? 'th-TH' : 'en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz });

/** Posts (newest first) under one header per patient-local day, keeping their order. */
export function groupByDay<P extends { created_at: string }>(posts: readonly P[], tz: string): StoryDay<P>[] {
  const days: StoryDay<P>[] = [];
  for (const post of posts) {
    const date = localDay(post.created_at, tz);
    const last = days[days.length - 1];
    if (last?.date === date) last.posts.push(post);
    else days.push({ date, posts: [post] });
  }
  return days;
}

export type Jump = { kind: 'found' | 'nearest'; date: string } | { kind: 'load' } | { kind: 'none' };

/**
 * Where "Go to a day" should land. `dates` are the loaded days, newest first; `hasMore` says older pages exist.
 * found: that day is loaded · load: it may be in an older page, fetch one and ask again ·
 * nearest: nothing was shared that day, show the closest earlier one · none: nothing on or before it.
 */
export function jumpTarget(dates: readonly string[], wanted: string, hasMore: boolean): Jump {
  if (dates.includes(wanted)) return { kind: 'found', date: wanted };
  const oldest = dates[dates.length - 1];
  // While everything loaded is later than the day, an older page may still hold it. Otherwise the loaded run
  // of days already spans it, so nothing was shared that day.
  if (hasMore && (oldest === undefined || oldest > wanted)) return { kind: 'load' };
  const earlier = dates.find((d) => d < wanted);
  return earlier ? { kind: 'nearest', date: earlier } : { kind: 'none' };
}
