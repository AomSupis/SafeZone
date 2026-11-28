'use client';
import { useEffect, useState, useCallback } from 'react';
import type { Lang } from './caregiver/i18n';

const KEY = 'safezone.lang';
const EVENT = 'safezone-language';
export function useEntryLanguage() {
  const [lang, setState] = useState<Lang>('en');
  useEffect(() => {
    try { const saved = localStorage.getItem(KEY); if (saved === 'en' || saved === 'th') setState(saved); } catch { /* Keep English if storage is unavailable. */ }
    const update = (event: Event) => {
      const value = event instanceof StorageEvent ? (event.key === KEY ? event.newValue : null) : (event as CustomEvent<Lang>).detail;
      if (value === 'en' || value === 'th') setState(value);
    };
    window.addEventListener('storage', update);
    window.addEventListener(EVENT, update);
    return () => { window.removeEventListener('storage', update); window.removeEventListener(EVENT, update); };
  }, []);
  useEffect(() => { document.documentElement.lang = lang === 'th' ? 'th' : 'en-GB'; }, [lang]);
  const setLang = useCallback((value: Lang) => {
    setState(value);
    try { localStorage.setItem(KEY, value); } catch { /* Language still changes for this view. */ }
    window.dispatchEvent(new CustomEvent(EVENT, { detail: value }));
  }, []);
  return { lang, setLang, t: ENTRY_TEXT[lang] };
}

const en = {
  demo: 'DEMO EXPERIENCE', stepRole: 'Step 1 of 2: Choose your role', stepLogin: 'Step 2 of 2: Demo login',
  eyebrow: 'A LITTLE CLOSER, EVEN FROM AFAR', title: 'Care starts\nwith connection.',
  intro: 'A familiar voice. A helping hand.\nA little peace of mind for everyone.', choose: 'How will you use SafeZone?',
  forWho: 'For people living with memory or cognitive difficulties, including dementia, after a stroke or from medication side effects, and the people who care for them.',
  patient: "I'm receiving care", patientDesc: 'My companion and everyday support', caregiver: "I'm a caregiver", caregiverDesc: 'Stay connected to someone I care for',
  continue: 'Continue', chooseNote: 'Choose a role to explore its own home screen.', changeRole: 'Change role',
  patientTag: 'RECEIVING CARE', caregiverTag: 'CAREGIVER', welcome: 'Welcome back.', registerTitle: 'Make yourself\nat home.',
  patientIntro: 'Your own space for a little everyday support.', caregiverIntro: 'Your familiar care circle, all in one place.',
  accountAction: 'Demo account action', login: 'Log in', register: 'Register', name: 'What should we call you?',
  loginNote: 'Demo only. No email, password or real account needed. This profile stays in this browser tab.',
  nameError: 'Please enter a name to continue.', storageError: 'Please allow browser storage for this demo, then try again.',
  opening: 'Opening…', enter: 'Enter demo', create: 'Create demo profile',
  patientPreview: 'Your companion home', caregiverPreview: 'Your caregiver home',
  patientPreviewDesc: 'A simple space for support and connection.', caregiverPreviewDesc: 'Location, outings and care alerts in one place.',
  footer: 'Made for moments of reassurance.', footerNote: 'Simulated data · No real account or identity verification',
  loading: 'Opening SafeZone…', caregiverDemo: 'Caregiver demo', switchLogout: 'Switch role / Log out', logout: 'Log out',
  patientDemo: 'RECEIVING CARE · DEMO', hello: (name: string) => `Hello, ${name}.`,
  homeIntro: 'A little company.\nA helping hand when you need it.', soon: 'COMING NEXT', companion: 'Your AI care companion',
  companionDesc: 'A gentle conversation, everyday support and a summary you choose to share.', meet: 'Talk with your companion',
  day: 'Story', dayDesc: 'Share photos, videos and little moments',
  chatNotice: 'AI conversation is not connected yet. We will build this together next. No message has been sent.',
  dayNotice: 'Daily plans will appear here in the next version. No reminder has been scheduled.',
  homeFooter: 'Your companion home is ready.', homeFooterNote: 'Demo care companion · Not a human nurse or medical service',
};
const th: typeof en = {
  demo: 'โหมดสาธิต', stepRole: 'ขั้นตอนที่ 1 จาก 2: เลือกบทบาท', stepLogin: 'ขั้นตอนที่ 2 จาก 2: เข้าสู่ระบบสาธิต',
  eyebrow: 'ใกล้กันได้ แม้อยู่ไกล', title: 'ความห่วงใย\nเริ่มที่ความผูกพัน',
  intro: 'เสียงที่คุ้นเคย คนที่พร้อมช่วยเหลือ\nเพื่อความอุ่นใจของทุกคน', choose: 'คุณจะใช้ SafeZone ในบทบาทใด?',
  forWho: 'สำหรับผู้ที่มีปัญหาด้านความจำหรือการรับรู้ รวมถึงภาวะสมองเสื่อม หลังโรคหลอดเลือดสมอง หรือจากผลข้างเคียงของยา และคนที่คอยดูแล',
  patient: 'ฉันเป็นผู้รับการดูแล', patientDesc: 'เพื่อนพูดคุยและผู้ช่วยในชีวิตประจำวัน', caregiver: 'ฉันเป็นผู้ดูแล', caregiverDesc: 'ติดตามและดูแลคนที่คุณห่วงใย',
  continue: 'ดำเนินการต่อ', chooseNote: 'เลือกบทบาทเพื่อเข้าสู่หน้าหลักของคุณ', changeRole: 'เปลี่ยนบทบาท',
  patientTag: 'ผู้รับการดูแล', caregiverTag: 'ผู้ดูแล', welcome: 'ยินดีต้อนรับกลับ', registerTitle: 'ยินดีต้อนรับ\nสู่ SafeZone',
  patientIntro: 'พื้นที่ของคุณ พร้อมเป็นเพื่อนและช่วยเหลือในทุกวัน', caregiverIntro: 'เชื่อมต่อกับคนที่คุณห่วงใยได้ในที่เดียว',
  accountAction: 'เข้าสู่ระบบหรือลงทะเบียนในโหมดสาธิต', login: 'เข้าสู่ระบบ', register: 'ลงทะเบียน', name: 'อยากให้เราเรียกคุณว่าอะไร?',
  loginNote: 'สำหรับสาธิตเท่านั้น ไม่ต้องใช้อีเมล รหัสผ่าน หรือบัญชีจริง โปรไฟล์นี้จะอยู่ในแท็บเบราว์เซอร์นี้เท่านั้น',
  nameError: 'กรุณากรอกชื่อก่อนดำเนินการต่อ', storageError: 'กรุณาอนุญาตให้เบราว์เซอร์จัดเก็บข้อมูลสำหรับการสาธิต แล้วลองอีกครั้ง',
  opening: 'กำลังเปิด…', enter: 'เข้าสู่โหมดสาธิต', create: 'สร้างโปรไฟล์สาธิต',
  patientPreview: 'หน้าหลักของผู้รับการดูแล', caregiverPreview: 'หน้าหลักของผู้ดูแล',
  patientPreviewDesc: 'พื้นที่เรียบง่ายสำหรับพูดคุยและรับความช่วยเหลือ', caregiverPreviewDesc: 'ดูตำแหน่ง แผนการออกไปข้างนอก และการแจ้งเตือนได้ในที่เดียว',
  footer: 'เพื่อช่วงเวลาแห่งความอุ่นใจ', footerNote: 'ข้อมูลจำลอง · ไม่มีบัญชีจริงหรือการยืนยันตัวตน',
  loading: 'กำลังเปิด SafeZone…', caregiverDemo: 'ผู้ดูแล · โหมดสาธิต', switchLogout: 'เปลี่ยนบทบาท / ออกจากระบบ', logout: 'ออกจากระบบ',
  patientDemo: 'ผู้รับการดูแล · โหมดสาธิต', hello: (name: string) => `สวัสดี คุณ${name}`,
  homeIntro: 'มีเพื่อนคอยพูดคุย\nมีคนพร้อมช่วยเมื่อคุณต้องการ', soon: 'เร็ว ๆ นี้', companion: 'เพื่อนผู้ช่วยดูแล AI ของคุณ',
  companionDesc: 'พูดคุยอย่างอ่อนโยน รับความช่วยเหลือในแต่ละวัน และเลือกแบ่งปันสรุปได้ด้วยตัวเอง', meet: 'คุยกับเพื่อนผู้ช่วยของคุณ',
  day: 'เรื่องราว', dayDesc: 'แบ่งปันรูปภาพ วิดีโอ และช่วงเวลาดี ๆ',
  chatNotice: 'ยังไม่ได้เชื่อมต่อระบบสนทนา AI เราจะเพิ่มฟีเจอร์นี้ในขั้นตอนถัดไป ยังไม่มีการส่งข้อความใด ๆ',
  dayNotice: 'แผนประจำวันจะแสดงที่นี่ในเวอร์ชันถัดไป ยังไม่มีการตั้งการแจ้งเตือน',
  homeFooter: 'หน้าหลักของคุณพร้อมแล้ว', homeFooterNote: 'ผู้ช่วยดูแลในโหมดสาธิต · ไม่ใช่พยาบาลจริงหรือบริการทางการแพทย์',
};
export const ENTRY_TEXT = { en, th };
