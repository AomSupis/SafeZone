import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DICTS} from '../lib/caregiver/i18n.ts';
import {alertTitle, homeBanner} from '../lib/caregiver/home-banner.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('caregiver Home has no Conversation history, History, Share or outing-management controls', () => {
  const home = read('../components/caregiver/Home.tsx');
  assert.doesNotMatch(home, /care-reports/);
  assert.doesNotMatch(home, /name: 'history'/);
  assert.doesNotMatch(home, /name: 'share'/);
  assert.doesNotMatch(home, /name: 'outing'/);
  assert.doesNotMatch(home, /askCompanion|outingEvent/);
  assert.doesNotMatch(home, /Conversation history|ประวัติการสนทนา/);
});

test('caregiver Home keeps Go to her (directions) and Call her (the call flow) as its two actions', () => {
  const home = read('../components/caregiver/Home.tsx');
  assert.match(home, /href=\{directionsUrl\(latest\)\} target="_blank" rel="noopener noreferrer"/);
  assert.match(home, /<button type="button" className="cg-btn cg-btn-primary cg-btn-xl" disabled><Nav size=\{24\} \/>\{t\.go\}/, 'disabled when there is no location');
  assert.match(home, /<CallMumButton label=\{t\.callHer\} \/>/);
  const actions = home.slice(home.indexOf('cg-home-actions'), home.indexOf('cg-foot'));
  assert.equal((actions.match(/cg-btn-xl/g) ?? []).length, 2, 'Go to her (link or disabled button)');
  assert.match(actions, /CallMumButton/);
  // The bell and the locate control stay.
  assert.match(home, /cg-bell[^>]*onClick=\{\(\) => go\(\{ name: 'alert', key: alerts\[0\]\?\.key \?\? null \}\)\}/);
  assert.match(home, /cg-locate/);
  // CallMumButton still rings her and opens the call screen.
  const ui = read('../components/caregiver/ui.tsx');
  assert.match(ui, /const href = telHref\(PERSON\.phone\)/);
  assert.match(ui, /go\(\{ name: 'call', at: /);
});

test('Go to her and Call her have EN and TH copy', () => {
  assert.equal(DICTS.en.go, 'Go to her');
  assert.equal(DICTS.th.go, 'ไปหาแม่');
  assert.equal(DICTS.en.callHer, 'Call her');
  assert.equal(DICTS.th.callHer, 'โทรหาแม่');
  for (const lang of ['en', 'th']) {
    const t = DICTS[lang];
    assert.ok(t.bannerOpen && t.bannerMore(2).includes('2') && t.bannerLabel('x').includes('x'), lang);
  }
  assert.match(DICTS.th.bannerOpen, /[ก-๙]/);
});

test('the Home banner opens the first open alert and is absent when there are none', () => {
  const home = read('../components/caregiver/Home.tsx');
  assert.match(home, /const banner = homeBanner\(t, alerts\)/);
  assert.match(home, /\{banner && <button type="button" className="cg-home-banner"[^>]*onClick=\{\(\) => go\(\{ name: 'alert', key: banner\.key \}\)\}/);

  const t = DICTS.en;
  assert.equal(homeBanner(t, []), null);
  const zone = {kind: 'zone', key: 'zone-1', since: '2026-11-28T10:00:00Z'};
  const health = {kind: 'health', key: 'hr-2', since: '2026-11-28T10:01:00Z'};
  assert.deepEqual(homeBanner(t, [zone]), {key: 'zone-1', title: t.zoneTitle, more: 0});
  assert.deepEqual(homeBanner(t, [health, zone]), {key: 'hr-2', title: t.healthTitle, more: 1});
});

test('the banner headline matches the alert screen title for each act-now kind, in EN and TH', () => {
  const outing = (help = null) => ({companion_name: 'Priya', help});
  for (const lang of ['en', 'th']) {
    const t = DICTS[lang];
    assert.equal(alertTitle(t, {kind: 'zone'}), t.zoneTitle);
    assert.equal(alertTitle(t, {kind: 'health'}), t.healthTitle);
    assert.equal(alertTitle(t, {kind: 'carehelp'}), t.careHelpTitle);
    assert.equal(alertTitle(t, {kind: 'help', outing: outing('need_help')}), t.helpTitle('Priya'));
    assert.equal(alertTitle(t, {kind: 'help', outing: outing('cannot_see')}), t.lostTitle('Priya'));
    assert.equal(alertTitle(t, {kind: 'checkin', outing: outing()}), t.missTitle('Priya'));
    assert.equal(alertTitle(t, {kind: 'late', outing: outing()}), t.lateTitle);
    assert.equal(alertTitle(t, {kind: 'overdue', outing: outing()}), t.overTitle);
  }
});

test('Share location lives in Settings, and an open alert can still reach it', () => {
  assert.match(read('../components/caregiver/Settings.tsx'), /\{ label: t\.share, value: t\.shareLiveSub, onClick: \(\) => go\(\{ name: 'share' \}\) \}/);
  assert.match(read('../components/caregiver/Alerts.tsx'), /go\(\{ name: 'share' \}\)/);
});
