'use client';
// Interim Timeline tab root. It only links to the two existing views (walk history, shared conversation summaries);
// the combined day-by-day Timeline replaces this screen in a later slice.
import { Chevron, Clock, Shield } from './Icons';
import { useApp } from './context';

const TEXT = {
  en: {
    title: 'Timeline', intro: 'Places, alerts and shared conversation summaries.',
    note: 'One combined timeline is coming soon. For now, open each part below.',
    places: 'Places and alerts', placesDesc: 'Walk map and recent location events',
    chats: 'Conversation summaries', chatsDesc: 'Only summaries that were shared with you',
  },
  th: {
    title: 'ไทม์ไลน์', intro: 'สถานที่ การแจ้งเตือน และสรุปบทสนทนาที่แบ่งปันไว้',
    note: 'ไทม์ไลน์รวมจะมาในเร็ว ๆ นี้ ตอนนี้เปิดดูแต่ละส่วนได้ด้านล่าง',
    places: 'สถานที่และการแจ้งเตือน', placesDesc: 'แผนที่การเดินและเหตุการณ์ตำแหน่งล่าสุด',
    chats: 'สรุปบทสนทนา', chatsDesc: 'เฉพาะสรุปที่แบ่งปันกับคุณ',
  },
};

export default function Timeline() {
  const { lang, go } = useApp();
  const t = TEXT[lang];
  return <div className="cg-page">
    <div className="cg-bar"><span className="cg-bar-title"><h1 className="cg-h2 cg-inline">{t.title}</h1></span></div>
    <p className="cg-muted">{t.intro}<br/>{t.note}</p>
    <div className="cg-card cg-card-flush">
      <button type="button" className="cg-row" onClick={() => go({ name: 'history' })}>
        <Clock size={22}/><span className="cg-option-text"><strong>{t.places}</strong><span>{t.placesDesc}</span></span><Chevron size={18}/>
      </button>
      <button type="button" className="cg-row" onClick={() => go({ name: 'care-reports' })}>
        <Shield size={22}/><span className="cg-option-text"><strong>{t.chats}</strong><span>{t.chatsDesc}</span></span><Chevron size={18}/>
      </button>
    </div>
  </div>;
}
