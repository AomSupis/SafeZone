'use client';
// The patient's Settings tab: the language and signing out. (The caregiver's Settings tab has the same two, plus zones, outings and contacts.)
import { useEntryLanguage } from '../../lib/entry-i18n';
import type { DemoSession } from '../../lib/demo-session';
import LanguageSwitch from './LanguageSwitch';
import BrandLogo from '../brand/BrandLogo';

export default function PatientSettings({ session, onLogout }: { session: DemoSession; onLogout: () => void }) {
  const { lang, setLang, t } = useEntryLanguage();
  return <div className="sz-patient-settings" lang={lang}>
    <div className="sz-patient-top"><BrandLogo size="compact"/></div>
    <h1>{lang === 'th' ? 'ตั้งค่า' : 'Settings'}</h1>
    <section className="sz-setting" aria-labelledby="sz-set-lang">
      <h2 id="sz-set-lang">{lang === 'th' ? 'ภาษา' : 'Language'}</h2>
      <LanguageSwitch lang={lang} onChange={setLang}/>
    </section>
    <section className="sz-setting" aria-labelledby="sz-set-account">
      <h2 id="sz-set-account">{lang === 'th' ? 'บัญชี' : 'Account'}</h2>
      <p className="sz-setting-name"><strong>{session.name}</strong><span>{t.patientDemo}</span></p>
      <button type="button" className="sz-setting-logout" onClick={onLogout}>{t.logout}</button>
    </section>
    <p className="sz-note">{t.homeFooterNote}</p>
  </div>;
}
