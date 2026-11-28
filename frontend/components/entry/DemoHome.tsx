'use client';
import { Fragment, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useEntryLanguage } from '../../lib/entry-i18n';
import BrandLogo from '../brand/BrandLogo';
import CaregiverApp from '../caregiver/CaregiverApp';
import CheckInFeed from '../checkins/CheckInFeed';
import CompanionChat from '../companion/CompanionChat';
import GentleCheckIn from '../companion/GentleCheckIn';
import PatientHealth from './PatientHealth';
import PatientSettings from './PatientSettings';
import TabBar from '../nav/TabBar';
import { COMPANION_SESSION } from '../../lib/companion';
import { PATIENT_START, PATIENT_TAB_IDS, patientActiveTab, patientBarVisible, patientLeaveConversation, patientSelect, patientTalk, type PatientState } from '../../lib/tabs';
import { readDemoSession, roleHome, SESSION_KEY, type DemoRole, type DemoSession } from '../../lib/demo-session';

/** Who the care receiver's preview is signed in as (the demo household's ยายสาย). */
const PREVIEW_PATIENT: DemoSession = { role: 'patient', name: 'Yai Sai' };

export default function DemoHome({ role }: { role: DemoRole }) {
  const router = useRouter();
  const { lang, t } = useEntryLanguage();
  const [session, setSession] = useState<DemoSession | null>(null);
  const [preview, setPreview] = useState(false);
  const [state, setState] = useState<PatientState>(PATIENT_START);
  useEffect(() => {
    // The demo console's phone frame opens either app with ?preview=1, without signing in.
    if (new URLSearchParams(window.location.search).get('preview') === '1') {
      if (role === 'caregiver') setPreview(true); else setSession(PREVIEW_PATIENT);
      return;
    }
    const saved = readDemoSession();
    // Not signed in: sign in first, then come back to this exact screen (a LINE alert link, say).
    if (!saved) { router.replace(`/?next=${encodeURIComponent(window.location.pathname + window.location.search)}`); return; }
    if (saved.role !== role) { router.replace(roleHome(saved.role)); return; }
    setSession(saved);
  }, [role, router]);
  function logout() {
    try { sessionStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(COMPANION_SESSION); } catch { /* readDemoSession handles unavailable storage */ }
    router.replace('/');
  }
  if (preview) return <CaregiverApp/>;
  if (!session) return <div className="sz-loading" role="status"><BrandLogo/><p>{t.loading}</p></div>;
  // The caregiver app has its own tab bar; signing out lives in its Settings tab.
  if (role === 'caregiver') return <div className="sz-caregiver-session"><CaregiverApp session={{ name: session.name, logout }}/></div>;

  const tab = state.tab;
  const content = state.conversation
    ? <div className="sz-patient sz-patient-checkins"><CompanionChat person={session} onBack={() => setState(patientLeaveConversation)}/></div>
    : tab === 'story' ? <div className="sz-patient sz-patient-checkins"><CheckInFeed author={session}/></div>
    : tab === 'health' ? <div className="sz-patient sz-patient-checkins"><PatientHealth/></div>
    : tab === 'settings' ? <div className="sz-patient"><PatientSettings session={session} onLogout={logout}/></div>
    : <div className="sz-patient">
      <div className="sz-patient-top"><BrandLogo size="compact"/></div>
      <span className="sz-demo-tag">{t.patientDemo}</span>
      <div className="sz-greeting-icon" aria-hidden="true">☀</div>
      <h1>{t.hello(session.name)}</h1>
      <p className="sz-intro">{t.homeIntro}</p>
      <GentleCheckIn onTalk={() => setState(patientTalk)}/>
      <footer className="sz-entry-footer">{t.homeFooter}<br/><span>{t.homeFooterNote}</span></footer>
    </div>;
  return <div className="sz-entry sz-patient-shell" lang={lang}><div className="sz-patient-frame">
    <div className="sz-patient-header"><BrandLogo size="compact"/></div>
    <Fragment key={state.conversation ? 'conversation' : tab}>{content}</Fragment>
    {patientBarVisible(state) && <TabBar lang={lang} tabs={PATIENT_TAB_IDS} active={patientActiveTab(state)} onSelect={(next) => setState((s) => patientSelect(s, next))}/>}
  </div></div>;
}
