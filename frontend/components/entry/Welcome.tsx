'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useEntryLanguage } from '../../lib/entry-i18n';
import LanguageSwitch from './LanguageSwitch';
import BrandLogo from '../brand/BrandLogo';
import { afterSignIn, readDemoSession, SESSION_KEY, type DemoRole } from '../../lib/demo-session';

export default function Welcome() {
  const router = useRouter();
  const { lang, setLang, t } = useEntryLanguage();
  const [role, setRole] = useState<DemoRole | null>(null);
  const [step, setStep] = useState<'role' | 'login'>('role');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [error, setError] = useState<'' | 'nameError' | 'storageError'>('');
  const [entering, setEntering] = useState(false);
  useEffect(() => { const saved = readDemoSession(); if (saved) router.replace(afterSignIn(saved.role, window.location.search)); }, [router]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!role || !name.trim()) { setError('nameError'); return; }
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({ role, name: name.trim() }));
      setEntering(true);
      router.push(afterSignIn(role, window.location.search));
    } catch { setError('storageError'); }
  }

  return <div className="sz-entry" lang={lang}><div className="sz-welcome">
    <div className="sz-entry-top"><BrandLogo/><LanguageSwitch lang={lang} onChange={setLang}/></div>
    <span className="sz-demo-tag">{t.demo}</span>
    <div className="sz-progress" aria-label={step === 'role' ? t.stepRole : t.stepLogin}><span className="on"/><span className={step === 'login' ? 'on' : ''}/></div>
    {step === 'role' ? <>
      <p className="sz-eyebrow">{t.eyebrow}</p>
      <h1>{t.title}</h1>
      <p className="sz-intro">{t.intro}</p>
      <p className="sz-note">{t.forWho}</p>
      <h2>{t.choose}</h2>
      <div className="sz-role-list">
        <button className={`sz-role ${role === 'patient' ? 'selected' : ''}`} aria-pressed={role === 'patient'} onClick={() => setRole('patient')}>
          <span className="sz-role-icon" aria-hidden="true">♡</span><span><strong>{t.patient}</strong><small>{t.patientDesc}</small></span><span className="sz-radio" aria-hidden="true"/>
        </button>
        <button className={`sz-role ${role === 'caregiver' ? 'selected' : ''}`} aria-pressed={role === 'caregiver'} onClick={() => setRole('caregiver')}>
          <span className="sz-role-icon" aria-hidden="true">⌂</span><span><strong>{t.caregiver}</strong><small>{t.caregiverDesc}</small></span><span className="sz-radio" aria-hidden="true"/>
        </button>
      </div>
      <button className="sz-primary" disabled={!role} onClick={() => { setName(role === 'patient' ? (lang === 'th' ? 'สาย' : 'Sai') : (lang === 'th' ? 'นก' : 'Nok')); setStep('login'); }}>{t.continue} <span aria-hidden="true">→</span></button>
      <p className="sz-note">{t.chooseNote}</p>
    </> : <>
      <button className="sz-back" onClick={() => { setStep('role'); setError(''); }}>← {t.changeRole}</button>
      <p className="sz-eyebrow">{role === 'patient' ? t.patientTag : t.caregiverTag}</p>
      <h1>{mode === 'login' ? t.welcome : t.registerTitle}</h1>
      <p className="sz-intro">{role === 'patient' ? t.patientIntro : t.caregiverIntro}</p>
      <div className="sz-auth-tabs" role="group" aria-label={t.accountAction}>
        <button aria-pressed={mode === 'login'} className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>{t.login}</button>
        <button aria-pressed={mode === 'register'} className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>{t.register}</button>
      </div>
      <form onSubmit={submit}>
        <label className="sz-label" htmlFor="demo-name">{t.name}</label>
        <input id="demo-name" className="sz-input" autoComplete="nickname" maxLength={60} required value={name} onChange={e => { setName(e.target.value); setError(''); }} aria-describedby="demo-login-note"/>
        <p className="sz-form-note" id="demo-login-note">{t.loginNote}</p>
        {error && <p className="sz-error" role="alert">{t[error]}</p>}
        <button className="sz-primary" disabled={entering || !name.trim()} type="submit">{entering ? t.opening : mode === 'login' ? t.enter : t.create} <span aria-hidden="true">→</span></button>
      </form>
      <div className="sz-preview"><span aria-hidden="true">{role === 'patient' ? '♡' : '⌂'}</span><p><strong>{role === 'patient' ? t.patientPreview : t.caregiverPreview}</strong><br/>{role === 'patient' ? t.patientPreviewDesc : t.caregiverPreviewDesc}</p></div>
    </>}
    <footer className="sz-entry-footer">{t.footer}<br/><span>{t.footerNote}</span></footer>
  </div></div>;
}
