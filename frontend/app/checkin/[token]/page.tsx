'use client';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useParams } from 'next/navigation';
import { CAREGIVER_NAME } from '../../../lib/caregiver/config';
import { ApiError, apiFetch, paths, type CheckinRecorded, type CheckinView } from '../../../lib/api';
import { DICTS, type Lang } from '../../../lib/caregiver/i18n';
import BrandLogo from '../../../components/brand/BrandLogo';

// The page a companion opens from a LINE message. No account: the secret in the link is the credential.
type Action = 'depart' | 'not_yet' | 'arrived' | 'ok' | 'need_help' | 'cannot_see' | 'home';
type Prompt = 'depart' | 'arrive' | 'checkin' | 'none';
type View = CheckinView & { prompt: Prompt };

const LANG_KEY = 'safezone.lang';

export default function CheckInPage() {
  const { token } = useParams<{ token: string }>();
  const [lang, setLang] = useState<Lang>('en');
  const [view, setView] = useState<View | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'bad' | 'sent' | 'failed'>('loading');
  const [preferred, setPreferred] = useState<Action | null>(null);
  const [until, setUntil] = useState<string | null>(null);
  const t = DICTS[lang];
  const who = CAREGIVER_NAME[lang];

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LANG_KEY);
      if (saved === 'en' || saved === 'th') setLang(saved);
      else if (navigator.language.startsWith('th')) setLang('th');
    } catch { /* keep English */ }
    const wanted = new URLSearchParams(window.location.search).get('action');
    if (wanted && ['depart', 'not_yet', 'arrived', 'ok', 'need_help', 'cannot_see', 'home'].includes(wanted)) setPreferred(wanted as Action);
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<View>(paths.checkin(token))
      .then((v) => { if (!active) return; setView(v); setState('ready'); })
      // A 4xx means the link is wrong or expired; network and 5xx errors are worth a retry.
      .catch((e) => { if (active) setState(e instanceof ApiError && e.kind === 'client' ? 'bad' : 'failed'); });
    return () => { active = false; };
  }, [token]);

  const send = useCallback(async (action: Action) => {
    try {
      await apiFetch<CheckinRecorded>(paths.checkin(token), { method: 'POST', body: { action } });
      if (action === 'depart' && view) setUntil(new Date(Date.now() + view.travel_min * 60_000).toLocaleTimeString(lang === 'th' ? 'th-TH' : 'en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
      setState('sent');
    } catch (e) {
      // 409: the outing is over; 404: unknown link. Both mean this page can no longer help.
      setState(e instanceof ApiError && (e.status === 409 || e.status === 404) ? 'bad' : 'failed');
    }
  }, [token, view, lang]);

  const choose = (action: Action, label: string, tone: 'primary' | 'help' | 'lost' | 'plain') => {
    const lead = preferred === action || (!preferred && tone === 'primary');
    return <button key={action} type="button" className={`cg-ck-btn cg-ck-${tone}${lead ? ' cg-ck-lead' : ''}`} onClick={() => void send(action)}>{label}</button>;
  };

  let heading = '', sub = '', buttons: ReactNode = null;
  if (view?.prompt === 'depart') {
    heading = t.ckDepartTitle; sub = t.ckDepartSub(view.travel_min);
    buttons = <>{choose('depart', t.ckGo, 'primary')}{choose('not_yet', t.ckNotYet, 'plain')}</>;
  } else if (view?.prompt === 'arrive') {
    heading = t.ckArriveTitle; sub = t.ckArriveSub;
    buttons = <>{choose('arrived', t.ckArrived, 'primary')}{choose('need_help', t.ckHelp, 'help')}{choose('cannot_see', t.ckLost, 'lost')}</>;
  } else if (view?.prompt === 'checkin') {
    heading = t.ckCheckTitle; sub = t.ckCheckSub;
    buttons = <>{choose('ok', t.ckOk, 'primary')}{choose('need_help', t.ckHelp, 'help')}{choose('cannot_see', t.ckLost, 'lost')}</>;
  } else if (view) { heading = t.ckNothing; }

  return <main className="cg-shell cg-ck" lang={lang === 'th' ? 'th' : 'en-GB'}>
    <div className="cg-ck-page">
      <header className="cg-ck-top">
        <BrandLogo size="compact"/>
        <span className="cg-seg" role="group" aria-label="Language / ภาษา">
          <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>EN</button>
          <button type="button" aria-pressed={lang === 'th'} onClick={() => setLang('th')} lang="th">ไทย</button>
        </span>
      </header>
      {state === 'loading' && <p className="cg-p">{t.ckLoading}</p>}
      {state === 'bad' && <p className="cg-p" role="alert">{view ? t.ckClosed : t.ckBadLink}</p>}
      {state === 'failed' && <p className="cg-error" role="alert">{t.ckFail}</p>}
      {state === 'sent' && <section className="cg-ck-done" role="status">
        <h1 className="cg-h1">{t.ckThanks}</h1>
        <p className="cg-p">{t.ckThanksBody(who)}</p>
        {until && <p className="cg-p">{t.ckPausedUntil(until)}</p>}
      </section>}
      {(state === 'ready' || state === 'failed') && view && <>
        <p className="cg-small cg-muted">{view.title}</p>
        <h1 className="cg-h1">{heading}</h1>
        {sub && <p className="cg-p">{sub}</p>}
        <div className="cg-ck-buttons">{buttons}</div>
        {!['closed', 'ended', 'cancelled'].includes(view.phase) ? <button type="button" className="cg-ck-btn cg-ck-plain" onClick={() => void send('home')}>{t.ckHome}</button> : null}
        <p className="cg-small cg-muted">{t.ckWhy(who)}</p>
      </>}
    </div>
  </main>;
}
