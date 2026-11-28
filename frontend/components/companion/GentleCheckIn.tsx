'use client';
import { useCallback, useEffect, useState } from 'react';
import { companionCall, CARE_WORDS, type Preferences } from '../../lib/companion';
import { useEntryLanguage } from '../../lib/entry-i18n';

export default function GentleCheckIn({ onTalk }: { onTalk: () => void }) {
  const { lang, t: home } = useEntryLanguage(); const t = CARE_WORDS[lang];
  const [pref, setPref] = useState<Preferences | null>(null);
  const [due, setDue] = useState(false);
  const [settings, setSettings] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(false); const [saved, setSaved] = useState(false);
  const refresh = useCallback(async () => {
    try { const prompt = await companionCall<{ due: boolean; quiet: boolean }>('/prompt'); setDue(prompt.due); }
    catch { setError(true); }
  }, []);
  useEffect(() => {
    let active = true;
    void companionCall<Preferences>('/preferences').then(data => { if (active) setPref(data); }).catch(() => { if (active) setError(true); });
    void refresh(); const timer = setInterval(() => void refresh(), 30000);
    return () => { active = false; clearInterval(timer); };
  }, [refresh]);
  async function action(value: 'later' | 'dismiss' | 'accept') {
    if (busy) return; setBusy(true); setError(false);
    try { await companionCall('/prompt', 'POST', { action: value }); setDue(false); if (value === 'accept') onTalk(); }
    catch { setError(true); } finally { setBusy(false); }
  }
  async function save() {
    if (!pref || busy) return; setBusy(true); setSaved(false);
    try { setPref(await companionCall<Preferences>('/preferences', 'PUT', pref)); setSaved(true); await refresh(); }
    catch { setError(true); } finally { setBusy(false); }
  }
  return <section className="sz-companion-card ai-companion-home" aria-label={home.companion}>
    <button className="ai-home-settings" aria-label={t.proactive} onClick={() => { setSettings(!settings); setSaved(false); }} aria-expanded={settings}>⚙</button>
    <span className="sz-role-icon" aria-hidden="true">♡</span>
    <h2>{home.companion}</h2>
    <p aria-live="polite">{due ? t.greetingText : t.homeVoice}</p>
    <button className="sz-primary" onClick={onTalk}>{t.voiceTalk} <span aria-hidden="true">→</span></button>
    {due && <div className="ai-row"><button className="ai-link" disabled={busy} onClick={() => void action('later')}>{t.later}</button><button className="ai-link" disabled={busy} onClick={() => void action('dismiss')}>{t.notNow}</button></div>}
    {settings && pref && <div className="ai-preferences">
      <label className="ai-option"><input type="checkbox" checked={pref.enabled} onChange={e => setPref({ ...pref, enabled: e.target.checked })}/>{t.enabled}</label>
      <label>{t.morning}<select value={pref.morning_hour} onChange={e => setPref({ ...pref, morning_hour: Number(e.target.value) })}>{Array.from({ length: 14 }, (_, i) => i + 7).map(hour => <option value={hour} key={hour}>{String(hour).padStart(2, '0')}:00</option>)}</select></label>
      <label>{t.afternoon}<select value={pref.afternoon_hour} onChange={e => setPref({ ...pref, afternoon_hour: Number(e.target.value) })}>{Array.from({ length: 14 }, (_, i) => i + 7).map(hour => <option value={hour} key={hour}>{String(hour).padStart(2, '0')}:00</option>)}</select></label>
      <button className="ai-secondary" disabled={busy} onClick={() => void save()}>{t.save}</button>{saved && <p role="status">{t.saved}</p>}
      <p className="ai-fine">{t.activeOnly}</p>
    </div>}
    {error && settings && <p className="ai-error" role="alert">{t.preferenceError}</p>}
  </section>;
}
