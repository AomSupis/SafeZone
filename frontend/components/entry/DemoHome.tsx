'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useEntryLanguage } from '../../lib/entry-i18n';
import LanguageSwitch from './LanguageSwitch';
import BrandLogo from '../brand/BrandLogo';
import CaregiverApp from '../caregiver/CaregiverApp';
import CheckInFeed from '../checkins/CheckInFeed';
import CompanionChat from '../companion/CompanionChat';
import GentleCheckIn from '../companion/GentleCheckIn';
import PatientHealth from './PatientHealth';
import { COMPANION_SESSION } from '../../lib/companion';
import { HEALTH_DICTS } from '../../lib/health';
import { readDemoSession, roleHome, SESSION_KEY, type DemoRole, type DemoSession } from '../../lib/demo-session';

export default function DemoHome({ role }: { role: DemoRole }) {
  const router = useRouter();
  const { lang, setLang, t } = useEntryLanguage();
  const [session, setSession] = useState<DemoSession | null>(null);
  const [preview, setPreview] = useState(false);
  const [checkins, setCheckins] = useState(false);
  const [conversation, setConversation] = useState(false);
  const [health, setHealth] = useState(false);
  useEffect(() => {
    // The existing presentation console embeds the caregiver view independently.
    if (role === 'caregiver' && new URLSearchParams(window.location.search).get('preview') === '1') { setPreview(true); return; }
    const saved = readDemoSession();
    if (!saved) { router.replace('/'); return; }
    if (saved.role !== role) { router.replace(roleHome(saved.role)); return; }
    setSession(saved);
  }, [role, router]);
  function logout() {
    try { sessionStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(COMPANION_SESSION); } catch { /* readDemoSession handles unavailable storage */ }
    router.replace('/');
  }
  if (preview) return <CaregiverApp/>;
  if (!session) return <div className="sz-loading" role="status"><BrandLogo/><p>{t.loading}</p></div>;
  if (role === 'caregiver') return <div className="sz-caregiver-session">
    <div className="sz-session-bar" lang={lang}><span><strong>{session.name}</strong> · {t.caregiverDemo}</span><button onClick={logout}>{t.switchLogout}</button></div>
    <CaregiverApp/>
  </div>;
  if (checkins) return <div className="sz-entry" lang={lang}><div className="sz-patient sz-patient-checkins"><CheckInFeed author={session} onBack={() => setCheckins(false)}/></div></div>;
  if (health) return <div className="sz-entry" lang={lang}><div className="sz-patient sz-patient-checkins"><PatientHealth onBack={() => setHealth(false)}/></div></div>;
  if (conversation) return <div className="sz-entry" lang={lang}><div className="sz-patient sz-patient-checkins"><CompanionChat person={session} onBack={() => setConversation(false)}/></div></div>;
  return <div className="sz-entry" lang={lang}><div className="sz-patient">
    <div className="sz-patient-top"><BrandLogo size="compact"/><div className="sz-patient-tools"><LanguageSwitch lang={lang} onChange={setLang}/><button className="sz-back" onClick={logout}>{t.logout}</button></div></div>
    <span className="sz-demo-tag">{t.patientDemo}</span>
    <div className="sz-greeting-icon" aria-hidden="true">☀</div>
    <h1>{t.hello(session.name)}</h1>
    <p className="sz-intro">{t.homeIntro}</p>
    <GentleCheckIn onTalk={() => setConversation(true)}/>
    <button className="sz-patient-action" onClick={() => setCheckins(true)}><span aria-hidden="true">☷</span><span><strong>{t.day}</strong><small>{t.dayDesc}</small></span><span aria-hidden="true">›</span></button>
    <button className="sz-patient-action" onClick={() => setHealth(true)}><span aria-hidden="true">♥</span><span><strong>{HEALTH_DICTS[lang].patientOpen}</strong><small>{HEALTH_DICTS[lang].patientOpenDesc}</small></span><span aria-hidden="true">›</span></button>
    <footer className="sz-entry-footer">{t.homeFooter}<br/><span>{t.homeFooterNote}</span></footer>
  </div></div>;
}
