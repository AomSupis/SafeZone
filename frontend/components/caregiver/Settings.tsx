'use client';
import { Chevron } from './Icons';
import { Avatar, Badge, BackBar, LangToggle } from './ui';
import { useApp } from './context';
import { CARE_CIRCLE, COMPANIONS, ESCALATION, PERSON } from '../../lib/caregiver/config';
import { ENTRY_TEXT } from '../../lib/entry-i18n';

export function SettingsScreen() {
  const { t, lang, data, go, session } = useApp();
  const account = ENTRY_TEXT[lang];
  const zoneList = data.zones.map((z) => (z.shape === 'polygon' ? z.name : `${z.name} · ${Math.round(z.radius_m)} m`)).join(', ');
  const groups: { head: string; rows: { label: string; value: string; onClick?: () => void }[] }[] = [
    { head: t.gMum, rows: [
      { label: t.outings, value: t.outingsVal(data.outings.filter((o) => o.phase === 'upcoming' || o.zone_open).length), onClick: () => go({ name: 'outings' }) },
      { label: t.zones, value: t.zonesVal(zoneList), onClick: () => go({ name: 'zones' }) },
      { label: t.places, value: t.placesVal(data.places.map((p) => p.name).join(', ')), onClick: () => go({ name: 'place' }) },
      { label: t.walks, value: t.walksVal },
      { label: t.contacts, value: data.contacts.length ? data.contacts.map((c) => c.name).join(', ') : t.ecEmpty, onClick: () => go({ name: 'contacts' }) },
    ] },
    { head: t.gFamily, rows: [
      { label: t.careTeam, value: t.careTeamVal([t.you, ...CARE_CIRCLE.map((c) => c.name[lang])].join(', ')), onClick: () => go({ name: 'who' }) },
    ] },
    { head: t.gSharing, rows: [
      { label: t.share, value: t.shareLiveSub, onClick: () => go({ name: 'share' }) },
      { label: t.line, value: t.lineVal },
    ] },
  ];
  return <div className="cg-page">
    <div className="cg-bar"><span className="cg-bar-title"><h1 className="cg-h2 cg-inline">{t.settings}</h1></span></div>
    <div className="cg-card cg-person">
      <Avatar initial={PERSON.initial} colour="#6B3F69" size={52} />
      <span className="cg-option-text"><strong>{PERSON.fullName[lang]}</strong><span>{PERSON.nickname[lang]} · {t.plan1}</span></span>
      <button type="button" className="cg-link">{t.switch}</button>
    </div>
    {groups.map((g) => <section key={g.head} className="cg-group">
      <h2>{g.head}</h2>
      <div className="cg-card cg-card-flush">
        {g.rows.map((r) => <button key={r.label} type="button" className="cg-row" onClick={r.onClick} aria-disabled={!r.onClick}>
          <span className="cg-option-text"><strong>{r.label}</strong><span>{r.value}</span></span>
          <Chevron size={18} />
        </button>)}
      </div>
    </section>)}
    <section className="cg-group">
      <h2>{t.gApp}</h2>
      <div className="cg-card cg-row cg-row-static"><strong>{t.language}</strong><LangToggle long /></div>
      {session && <div className="cg-card cg-row cg-row-static">
        <span className="cg-option-text"><strong>{session.name}</strong><span>{account.caregiverDemo}</span></span>
        <button type="button" className="cg-btn cg-btn-outline" onClick={session.logout}>{account.switchLogout}</button>
      </div>}
    </section>
  </div>;
}

export function WhoScreen() {
  const { t, lang } = useApp();
  const meta = { zone: { tone: 'urgent', badge: t.urgent, title: t.lvZone }, signal: { tone: 'check', badge: t.check, title: t.lvSignal }, route: { tone: 'heads', badge: t.heads, title: t.lvRoute } } as const;
  return <div className="cg-page">
    <BackBar title={<h1 className="cg-h2 cg-inline">{t.careTeam}</h1>} label={t.backToSettings} />
    <div className="cg-card">
      <div className="cg-spread"><h2 className="cg-label">{t.teamPeople}</h2><button type="button" className="cg-link">{t.invite}</button></div>
      <div className="cg-people">
        <span><Avatar initial={t.you} colour="#2B211C" size={44} /><strong>{t.you}</strong></span>
        {CARE_CIRCLE.map((c) => <span key={c.id}><Avatar initial={c.initial} colour={c.colour} size={44} /><strong>{c.name[lang]}</strong><small>{c.role[lang].split(' · ')[0]}</small></span>)}
      </div>
    </div>
    <div className="cg-card">
      <h2 className="cg-label">{t.teamHelpers}</h2>
      <div className="cg-people">
        {COMPANIONS.map((c) => <span key={c.id}><Avatar initial={c.initial} colour={c.colour} size={44} /><strong>{c.name[lang]}</strong><small>{c.role[lang].split(' · ')[0]}</small></span>)}
      </div>
      <p className="cg-small cg-muted">{t.teamHelpersNote}</p>
    </div>
    <div><h2 className="cg-h3">{t.whoHears}</h2><p className="cg-small cg-muted">{t.tbc}</p></div>
    {ESCALATION.map((e) => <section key={e.kind} className="cg-card">
      <div className="cg-row-8"><Badge tone={meta[e.kind].tone}>{meta[e.kind].badge}</Badge><h3 className="cg-h3 cg-inline">{meta[e.kind].title}</h3></div>
      <ol className="cg-steps">{e.steps.map((s, i) => <li key={i}><span>{i + 1}</span><span className="cg-option-text"><strong>{s.who[lang]}</strong><span>{s.when[lang]}</span></span></li>)}</ol>
    </section>)}
  </div>;
}
