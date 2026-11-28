import type { CareReport, Topic } from './companion';
export type Overview = {
  date: string; timezone: string; session_count: number; patient_turns: number; unreviewed: number;
  highlights: { name: string; quote: string; report_id: string; message_id: number; topics: Topic[] }[];
  topics: Topic[]; unknown: Topic[];
};
export const REPORT_WORDS = {
  en: {
    overall: 'Overall report', today: 'Today’s overview', history: 'Conversations', next: 'Suggested next step',
    all: 'All', filter: 'Conversation dates', about: 'About this conversation', sharedNotes: 'Shared replies',
    restCompany: 'Rest & company', feelingsSupport: 'Feelings & support', littleCheckin: 'A little check-in',
    shortTopic: { sleep: 'Rest & sleep', food: 'Food & drink', mood: 'Feelings', plans: 'Daily life', support: 'Support' },
    unknown: 'Not clear from the conversation', emptyToday: 'No conversations from today have been shared yet.',
    scope: 'Based only on shared replies. Transcripts may contain mistakes; this is not a clinical assessment.',
    view: 'View conversation', viewReplies: 'View shared replies', summaryOnly: 'Only the summary was shared. The full conversation is private.',
    preview: 'Full conversation', shareMore: 'Share full conversation too', loading: 'Loading conversation…', failed: 'Could not load the conversation.', retry: 'Try again',
    support: 'Ask what support would be welcome and whether they would like a call or some company.',
    mood: 'Check in about their feelings and ask whether they would like some company.',
    sleep: 'Ask how their rest is going and what would help them feel comfortable today.',
    food: 'Ask whether they would like support with food or drinks.',
    general: 'Ask if there is anything they would like to follow up on, at their own pace.',
    attribution: (name: string) => `${name} shared:`, basis: (n: number) => `${n} shared ${n === 1 ? 'conversation' : 'conversations'}`,
    empty: 'There are no shared conversations in this view.',
  },
  th: {
    overall: 'รายงานภาพรวม', today: 'ภาพรวมวันนี้', history: 'บทสนทนา', next: 'ข้อเสนอแนะในการติดตาม',
    all: 'ทั้งหมด', filter: 'วันที่สนทนา', about: 'เกี่ยวกับบทสนทนานี้', sharedNotes: 'คำตอบที่แบ่งปัน',
    restCompany: 'การพักผ่อนและเพื่อนคุย', feelingsSupport: 'ความรู้สึกและการช่วยเหลือ', littleCheckin: 'แวะทักทาย',
    shortTopic: { sleep: 'การพักผ่อน', food: 'อาหารและเครื่องดื่ม', mood: 'ความรู้สึก', plans: 'ชีวิตประจำวัน', support: 'ความช่วยเหลือ' },
    unknown: 'ข้อมูลที่ยังไม่ชัดเจนจากบทสนทนา', emptyToday: 'ยังไม่มีการแบ่งปันบทสนทนาของวันนี้',
    scope: 'อ้างอิงเฉพาะคำตอบที่แบ่งปัน การถอดเสียงอาจผิดพลาด และไม่ใช่การประเมินทางคลินิก',
    view: 'ดูบทสนทนา', viewReplies: 'ดูคำตอบที่แบ่งปัน', summaryOnly: 'แบ่งปันเฉพาะสรุป บทสนทนาฉบับเต็มยังเป็นส่วนตัว',
    preview: 'บทสนทนาฉบับเต็ม', shareMore: 'แบ่งปันบทสนทนาฉบับเต็มด้วย', loading: 'กำลังโหลดบทสนทนา…', failed: 'โหลดบทสนทนาไม่ได้', retry: 'ลองอีกครั้ง',
    support: 'ถามว่าอยากได้รับความช่วยเหลือแบบใด และอยากให้โทรหาหรือมีเพื่อนคุยไหม',
    mood: 'ถามไถ่ความรู้สึก และถามว่าอยากมีเพื่อนคุยไหม',
    sleep: 'ถามว่าพักผ่อนเป็นอย่างไร และวันนี้มีอะไรที่จะช่วยให้สบายขึ้นได้บ้าง',
    food: 'ถามว่าอยากให้ช่วยเรื่องอาหารหรือเครื่องดื่มไหม',
    general: 'ถามว่าอยากให้ติดตามเรื่องใดเพิ่มเติมไหม โดยคุยตามที่เจ้าตัวสะดวก',
    attribution: (name: string) => `${name} เล่าว่า:`, basis: (n: number) => `บทสนทนาที่แบ่งปัน ${n} ครั้ง`,
    empty: 'ยังไม่มีบทสนทนาที่แบ่งปันในรายการนี้',
  },
};
export function excerpt(text: string, limit = 170) {
  const characters = Array.from(text.trim().replace(/\s+/gu, ' '));
  return characters.length > limit ? characters.slice(0, limit).join('').trimEnd() + '…' : characters.join('');
}
export function conversationTitle(report: CareReport, lang: 'en' | 'th') {
  return topicsTitle(report.evidence.flatMap(item => item.topics), lang);
}
/** The same title from the topics alone (the Timeline's chat rows carry topics, not the evidence). */
export function topicsTitle(list: readonly Topic[], lang: 'en' | 'th') {
  const topics = new Set(list); const t = REPORT_WORDS[lang];
  if (topics.has('sleep') && topics.has('mood')) return t.restCompany;
  if (topics.has('mood') && topics.has('support')) return t.feelingsSupport;
  const first = [...topics][0]; return first ? t.shortTopic[first] : t.littleCheckin;
}
export function overviewNarrative(overview: Pick<Overview, 'highlights'>, lang: 'en' | 'th') {
  const groups = new Map<string, string[]>();
  for (const item of overview.highlights) groups.set(item.name, [...(groups.get(item.name) || []), `“${excerpt(item.quote)}”`]);
  return [...groups].map(([name, quotes]) => `${REPORT_WORDS[lang].attribution(name)} ${quotes.join(' ')}`).join('\n');
}
export function suggestedFollowup(topics: Topic[], lang: 'en' | 'th') {
  const t = REPORT_WORDS[lang];
  return topics.includes('support') ? t.support : topics.includes('mood') ? t.mood : topics.includes('sleep') ? t.sleep : topics.includes('food') ? t.food : t.general;
}
export function reportOverview(report: CareReport): Overview {
  const topics = [...new Set(report.evidence.flatMap(item => item.topics))];
  const highlights: Overview['highlights'] = []; const covered = new Set<Topic>();
  for (const item of report.evidence) {
    if (!highlights.length || item.topics.some(topic => !covered.has(topic))) {
      highlights.push({ ...item, name: report.name, report_id: report.id }); item.topics.forEach(topic => covered.add(topic));
      if (highlights.length === 3) break;
    }
  }
  return { date: '', timezone: '', session_count: 1, patient_turns: report.patient_turns, unreviewed: report.reviewed_at ? 0 : 1, highlights, topics, unknown: report.unknown };
}


// ---- Timeline overview card (R3 item 3) ---------------------------------------------------------------
// One compact card at the top of the Timeline: the daily overview of shared conversations for one day.
// Counts and topics only. No quotes: the chat rows below are the place a shared conversation is opened.

export type DayLike = { date: string; items: readonly { kind: string }[] };

/** The day the card is about: the most recent loaded day that has a shared chat, else `today`. Days are newest first. */
export function overviewDay(days: readonly DayLike[], today: string): string {
  return days.find((d) => d.items.some((i) => i.kind === 'chat'))?.date ?? today;
}

export const OVERVIEW_CARD_WORDS = {
  en: { title: 'Daily overview', conversations: (n: number) => `${n} shared ${n === 1 ? 'conversation' : 'conversations'}`,
    topics: 'Talked about', unreviewed: (n: number) => `${n} not read yet`, none: 'No conversations were shared this day.',
    loading: 'Loading the overview…', failed: 'Could not load the overview.', scope: 'Based only on what was shared. Not a clinical assessment.' },
  th: { title: 'ภาพรวมรายวัน', conversations: (n: number) => `บทสนทนาที่แบ่งปัน ${n} ครั้ง`,
    topics: 'พูดคุยเรื่อง', unreviewed: (n: number) => `ยังไม่ได้อ่าน ${n} ครั้ง`, none: 'วันนี้ไม่มีการแบ่งปันบทสนทนา',
    loading: 'กำลังโหลดภาพรวม…', failed: 'โหลดภาพรวมไม่ได้', scope: 'อ้างอิงเฉพาะสิ่งที่แบ่งปัน ไม่ใช่การประเมินทางคลินิก' },
};

/** What the card says for an overview, in the UI language. Never includes the highlights (her quoted words). */
export function overviewCardCopy(o: Pick<Overview, 'session_count' | 'topics' | 'unreviewed'>, lang: 'en' | 'th') {
  const w = OVERVIEW_CARD_WORDS[lang];
  if (o.session_count === 0) return { basis: w.none, topics: '', unreviewed: '' };
  const names = o.topics.map((topic) => REPORT_WORDS[lang].shortTopic[topic]).join(lang === 'th' ? ' · ' : ' · ');
  return { basis: w.conversations(o.session_count), topics: names, unreviewed: o.unreviewed > 0 ? w.unreviewed(o.unreviewed) : '' };
}
