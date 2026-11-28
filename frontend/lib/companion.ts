import { PATIENT_ID } from './caregiver/config';
import { apiFetch, ApiError, paths, type RequestOptions } from './api';
export const COMPANION_SESSION = 'safezone.companion.session';
export type Topic = 'sleep' | 'food' | 'mood' | 'plans' | 'support';
export type Message = { id: number; role: 'assistant' | 'user'; text: string; created_at: string; engine: string };
export type Conversation = { id: string; name?: string; mode: 'scripted' | 'openai' | 'realtime'; messages: Message[]; ended_at: string | null; report?: CareReport | null };
export type CareReport = {
  id: string; session_id?: string; name: string; mode: string; analysis_mode: string; patient_turns: number;
  facts: { topic: Topic; evidence_ids: number[] }[]; observations: { topic: Topic; count: number; evidence_ids: number[] }[];
  unknown: Topic[]; followup: string; support_evidence_ids: number[];
  evidence: { message_id: number; quote: string; topics: Topic[]; at: string }[];
  created_at: string; shared_at: string | null; reviewed_at: string | null; started_at: string; transcript_shared_at: string | null;
  ai_summary_status?: 'ready' | 'unavailable';
  ai_summary?: {
    overall: SummaryInsight; observations: SummaryInsight[]; follow_up: SummaryInsight[];
    unknown: { en: string; th: string }[];
  };
};
export type SummaryInsight = { en: string; th: string; evidence_ids: number[] };
export type Preferences = { enabled: boolean; timezone: string; morning_hour: number; afternoon_hour: number };
/** Callers compare `error.message` with the backend's detail code ('session_limit', 'model_unavailable', ...). */
export async function companionCall<T>(path: string, method: RequestOptions['method'] = 'GET', body?: unknown): Promise<T> {
  try {
    return await apiFetch<T>(paths.companion(PATIENT_ID, path), { method, body: body || undefined, timeoutMs: 45000 });
  } catch (e) {
    throw e instanceof ApiError ? new Error(e.detail || 'request_failed') : e;
  }
}

export const CARE_WORDS = {
  en: {
    title: 'Your care companion', nurse: 'AI care companion', back: 'Back', demo: 'Scripted demo', online: 'Online AI',
    intro: 'A gentle conversation, at your pace.', introNote: 'I am an AI assistant, not a human nurse. I can listen and help you prepare a note for your caregiver.',
    homeVoice: 'A gentle voice to check in, listen and help you share how you feel.', voiceTalk: 'Let’s talk',
    modeNote: 'Local demo uses scripted replies. No conversation is sent to an AI provider.',
    reportNote: 'Summaries use topic matching and your recorded replies. Voice transcripts can contain mistakes. Review the quotes; this is not a clinical assessment.',
    onlineChoice: 'Use online AI for this conversation', consent: 'I agree to send this conversation to OpenAI for replies. Location, photos and other people’s messages are not sent.',
    start: 'Start a conversation', starting: 'Getting ready…', placeholder: 'Tell me what is on your mind…', send: 'Send', sending: 'Listening…',
    finish: 'Finish & review my summary', generating: 'Preparing your summary…', newChat: 'Start another conversation',
    error: 'Something went wrong. Your message has not been cleared. Please try again.', modelError: 'The online AI could not respond. Your message was not saved or added to the conversation. Please try again.',
    emptyReport: 'Share a little about your day first, then we can prepare a summary.', limit: 'This conversation is full. Please review a summary and start another one.',
    typeTitle: 'Prefer typing? Write to me here, or tap a phrase.', quickTitle: 'You can start with', quick: ['I did not sleep well last night.', 'I am feeling lonely.', 'I would like Nam to call me.'], skip: 'I would rather talk later.',
    private: 'Review your summary and full conversation before choosing to share them with your caregiver.',
    consentTitle: 'Before we begin', summary: 'Your conversation summary', facts: 'What you said', observations: 'Conversation observations',
    unknown: 'Not identified in this conversation', followup: 'Suggested follow-up', source: 'Your own words · not independently verified',
    repeats: (n: number) => `Mentioned in ${n} separate replies. This does not establish a health condition.`,
    followSupport: 'Ask what support the person wants. Review the quoted words in context; no request has been sent and no medical conclusion is implied.',
    followGeneral: 'Ask whether the person would like any follow-up. Respect their preference; no action has been scheduled.',
    noObservations: 'No repeated topic was identified. That does not establish that everything is well.',
    noTopics: 'No listed topic was matched. The person’s exact words are retained below.',
    quotes: 'Your recorded replies', share: 'Share summary & conversation', shareConfirm: 'Your demo caregiver will see this summary and the complete conversation, including your replies and the AI’s responses. Please review the transcript first. No call, SMS or external notification will be sent.',
    confirm: 'Confirm sharing', cancel: 'Keep private', shared: 'Shared with your demo caregiver', keep: 'Keep this summary private',
    privateSaved: 'Kept private. You can return to review and share it later.', reports: 'Conversation history', reportsIntro: 'An overview of today, with shared conversations below.',
    today: 'Today', all: 'Recent conversations', daily: 'Today’s shared conversations', sessions: 'conversations', replies: 'self-reported replies', unreviewed: 'not yet reviewed',
    empty: 'No shared reports yet. The person can review a conversation summary and choose to share it.',
    review: 'Mark as reviewed', reviewed: 'Reviewed', refresh: 'Refresh', loadedError: 'Could not load reports. Please try again.',
    greeting: 'A little check-in?', greetingText: 'Hello. Would you like to tell me how your day is going?', talk: 'Yes, let’s talk', later: 'In 30 minutes', notNow: 'Not this time',
    proactive: 'Gentle check-ins', activeOnly: 'While this page is open · quiet hours 22:00–07:00 (Asia/Bangkok). No response does not trigger an alert.',
    enabled: 'Offer me gentle check-ins', morning: 'First check-in', afternoon: 'Second check-in', save: 'Save times', saved: 'Check-in preferences saved.', preview: 'Preview a greeting',
    quiet: 'It is quiet time. I will not interrupt you.', invitation: 'I am here if you feel like talking.', preferenceError: 'Could not save or load check-in settings. The first time must be earlier than the second. Please try again.',
    topic: { sleep: 'Rest and sleep', food: 'Food and drink', mood: 'Feelings and company', plans: 'Day and activities', support: 'Help, contact or discomfort' },
  },
  th: {
    title: 'เพื่อนผู้ช่วยดูแลของคุณ', nurse: 'เพื่อนผู้ช่วยดูแล AI', back: 'กลับ', demo: 'สาธิตด้วยบทสนทนาที่กำหนดไว้', online: 'AI ออนไลน์',
    intro: 'คุยกันอย่างอ่อนโยน ตามที่คุณสะดวก', introNote: 'ฉันเป็นผู้ช่วย AI ไม่ใช่พยาบาลจริง พร้อมรับฟังและช่วยเตรียมข้อความถึงผู้ดูแลค่ะ',
    homeVoice: 'พูดคุยด้วยเสียง แวะทักทาย รับฟัง และช่วยเล่าความรู้สึกให้ผู้ดูแล', voiceTalk: 'มาคุยกันนะคะ',
    modeNote: 'โหมดสาธิตใช้คำตอบที่กำหนดไว้ บทสนทนาจะไม่ถูกส่งไปยังผู้ให้บริการ AI',
    reportNote: 'สรุปจากการจับหัวข้อและคำตอบที่บันทึกไว้ การถอดเสียงอาจผิดพลาด โปรดตรวจคำพูดที่ยกมา ไม่ใช่การประเมินทางคลินิก',
    onlineChoice: 'ใช้ AI ออนไลน์สำหรับบทสนทนานี้', consent: 'ฉันยินยอมให้ส่งบทสนทนานี้ไปยัง OpenAI เพื่อรับคำตอบ โดยไม่ส่งตำแหน่ง รูปภาพ หรือข้อความของผู้อื่น',
    start: 'เริ่มพูดคุย', starting: 'กำลังเตรียม…', placeholder: 'มีอะไรอยากเล่าให้ฟังไหมคะ…', send: 'ส่ง', sending: 'กำลังรับฟัง…',
    finish: 'จบการคุยและดูสรุป', generating: 'กำลังเตรียมสรุป…', newChat: 'เริ่มบทสนทนาใหม่',
    error: 'มีข้อผิดพลาด ข้อความของคุณยังอยู่ กรุณาลองอีกครั้ง', modelError: 'AI ออนไลน์ตอบกลับไม่ได้ ข้อความนี้ยังไม่ได้บันทึกลงบทสนทนา กรุณาลองอีกครั้ง',
    emptyReport: 'เล่าเรื่องในวันนี้สักนิดก่อน แล้วเราค่อยมาดูสรุปกันนะคะ', limit: 'บทสนทนานี้เต็มแล้ว กรุณาดูสรุปแล้วเริ่มบทสนทนาใหม่',
    typeTitle: 'อยากพิมพ์แทนไหมคะ พิมพ์ตรงนี้หรือแตะประโยคด้านล่างได้เลย', quickTitle: 'เริ่มเล่าได้จาก', quick: ['เมื่อคืนฉันนอนไม่ค่อยหลับ', 'ฉันรู้สึกเหงา', 'ฉันอยากให้น้ำโทรมาหา'], skip: 'ฉันอยากคุยทีหลัง',
    private: 'ทบทวนสรุปและบทสนทนาฉบับเต็มก่อนเลือกแบ่งปันให้ผู้ดูแล',
    consentTitle: 'ก่อนเริ่มพูดคุย', summary: 'สรุปบทสนทนาของคุณ', facts: 'สิ่งที่คุณเล่า', observations: 'ข้อสังเกตจากบทสนทนา',
    unknown: 'หัวข้อที่ยังไม่พบในบทสนทนานี้', followup: 'ข้อเสนอแนะในการติดตาม', source: 'คำบอกเล่าของเจ้าตัว · ยังไม่ได้ตรวจสอบยืนยัน',
    repeats: (n: number) => `กล่าวถึงในคำตอบ ${n} ครั้ง ไม่สามารถสรุปว่าเป็นภาวะทางสุขภาพได้`,
    followSupport: 'ถามว่าเจ้าตัวต้องการความช่วยเหลือแบบใด อ่านคำพูดพร้อมบริบท ยังไม่ได้ส่งคำขอใด ๆ และไม่ใช่ข้อสรุปทางการแพทย์',
    followGeneral: 'ถามว่าอยากให้ติดตามเรื่องใดเพิ่มเติมไหม และเคารพความต้องการของเจ้าตัว ยังไม่ได้กำหนดการใด ๆ',
    noObservations: 'ยังไม่พบหัวข้อที่กล่าวซ้ำ ซึ่งไม่ได้หมายความว่าทุกอย่างปกติ',
    noTopics: 'ยังจับคู่กับหัวข้อที่กำหนดไม่ได้ คำพูดของเจ้าตัวแสดงไว้ด้านล่าง',
    quotes: 'คำตอบที่บันทึกไว้ของคุณ', share: 'แบ่งปันสรุปและบทสนทนา', shareConfirm: 'ผู้ดูแลในโหมดสาธิตจะเห็นสรุปและบทสนทนาฉบับเต็ม ทั้งคำตอบของคุณและของ AI โปรดทบทวนข้อความถอดเสียงก่อน จะไม่มีการโทร ส่ง SMS หรือแจ้งเตือนภายนอก',
    confirm: 'ยืนยันการแบ่งปัน', cancel: 'เก็บไว้เป็นส่วนตัว', shared: 'แบ่งปันกับผู้ดูแลในโหมดสาธิตแล้ว', keep: 'เก็บสรุปนี้เป็นส่วนตัว',
    privateSaved: 'เก็บไว้เป็นส่วนตัวแล้ว คุณกลับมาทบทวนและแบ่งปันภายหลังได้', reports: 'ประวัติการสนทนา', reportsIntro: 'ภาพรวมของวันนี้ พร้อมบทสนทนาที่แบ่งปันไว้ด้านล่าง',
    today: 'วันนี้', all: 'บทสนทนาล่าสุด', daily: 'บทสนทนาที่แบ่งปันวันนี้', sessions: 'บทสนทนา', replies: 'คำตอบจากเจ้าตัว', unreviewed: 'ยังไม่ได้ทบทวน',
    empty: 'ยังไม่มีรายงานที่แบ่งปัน เจ้าตัวทบทวนสรุปแล้วเลือกแบ่งปันให้คุณได้',
    review: 'ทำเครื่องหมายว่าทบทวนแล้ว', reviewed: 'ทบทวนแล้ว', refresh: 'รีเฟรช', loadedError: 'โหลดรายงานไม่ได้ กรุณาลองอีกครั้ง',
    greeting: 'แวะมาทักทายสักนิดไหมคะ?', greetingText: 'สวัสดีค่ะ อยากเล่าให้ฟังไหมว่าวันนี้เป็นอย่างไรบ้าง?', talk: 'ได้เลย มาคุยกัน', later: 'อีก 30 นาที', notNow: 'ไว้ครั้งหน้า',
    proactive: 'แวะทักทายอย่างอ่อนโยน', activeOnly: 'ทำงานขณะเปิดหน้านี้ · งดรบกวน 22:00–07:00 (Asia/Bangkok) ไม่ตอบกลับจะไม่สร้างการแจ้งเตือน',
    enabled: 'ให้ผู้ช่วยแวะมาทักทาย', morning: 'ทักทายครั้งแรก', afternoon: 'ทักทายครั้งที่สอง', save: 'บันทึกเวลา', saved: 'บันทึกการตั้งค่าทักทายแล้ว', preview: 'ดูตัวอย่างการทักทาย',
    quiet: 'ขณะนี้เป็นช่วงงดรบกวน ฉันจะไม่ขัดจังหวะนะคะ', invitation: 'ฉันอยู่ตรงนี้ ถ้าคุณอยากคุยค่ะ', preferenceError: 'โหลดหรือบันทึกการตั้งค่าไม่ได้ เวลาครั้งแรกต้องก่อนเวลาครั้งที่สอง กรุณาลองอีกครั้ง',
    topic: { sleep: 'การพักผ่อนและการนอน', food: 'อาหารและเครื่องดื่ม', mood: 'ความรู้สึกและเพื่อนคุย', plans: 'แผนและกิจกรรม', support: 'ความช่วยเหลือ การติดต่อ หรือความไม่สบาย' },
  },
};
