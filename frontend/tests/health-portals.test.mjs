import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {paths} from '../lib/api.ts';
import {HEALTH_DICTS, PORTAL_IDS, defaultPortals, demoConnected, healthIntro, portalAction, portalList, portalNote, portalNoteText, portalRows, shownAsLine} from '../lib/health.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const SAMPLE = 'Sample data, not from a real device';
const portal = (id, over = {}) => ({...defaultPortals().find((p) => p.id === id), ...over});
const exportGarmin = portal('garmin', {state: 'connected', source: 'export', demo: false, label: 'From a Garmin personal data export', switchable: false});

test('portal paths match backend/health_portals.py', () => {
  assert.equal(paths.healthPortals('patient_001'), '/patients/patient_001/health/portals');
  assert.equal(paths.healthPortal('patient_001', 'apple_watch', 'connect'), '/patients/patient_001/health/portals/apple_watch/connect');
  assert.equal(paths.healthPortal('p', 'whoop', 'disconnect'), '/patients/p/health/portals/whoop/disconnect');
});

test('defaults: three sample switches, not connected, in a fixed order', () => {
  assert.deepEqual(PORTAL_IDS, ['garmin', 'whoop', 'apple_watch']);
  const list = portalList(null);
  assert.deepEqual(list.map((p) => p.id), ['garmin', 'whoop', 'apple_watch']);
  assert.ok(list.every((p) => p.state === 'disconnected' && p.source === 'sample' && p.demo && p.switchable && p.label === SAMPLE));
  assert.deepEqual(portalList([portal('whoop', {state: 'connected'})]).map((p) => p.state), ['disconnected', 'connected', 'disconnected']);
});

test('the action toggles, and a real Garmin export has no switch', () => {
  assert.equal(portalAction(portal('whoop')), 'connect');
  assert.equal(portalAction(portal('whoop', {state: 'connected'})), 'disconnect');
  assert.equal(portalAction(exportGarmin), null);
  assert.equal(portalAction(undefined), null);
});

test('rows say Connected (sample) or Not connected, with Connect / Disconnect, in English and Thai', () => {
  const en = HEALTH_DICTS.en, th = HEALTH_DICTS.th;
  assert.equal(en.portalConnected, 'Connected · sample data, not from a real device');
  assert.equal(en.portalNotConnected, 'Not connected');
  assert.equal(en.connect, 'Connect');
  assert.equal(en.disconnect, 'Disconnect');
  assert.ok(th.portalConnected.includes('ข้อมูลตัวอย่าง') && th.portalConnected.includes('ไม่ได้มาจากอุปกรณ์จริง'));
  assert.equal(th.portalNotConnected, 'ยังไม่ได้เชื่อมต่อ');
  assert.equal(th.connect, 'เชื่อมต่อ');
  assert.equal(th.disconnect, 'ยกเลิกการเชื่อมต่อ');

  const rows = portalRows(en, [portal('whoop', {state: 'connected'})]);
  const whoop = rows.find((r) => r.id === 'whoop');
  assert.deepEqual(whoop, {id: 'whoop', name: 'Whoop', connected: true, status: en.portalConnected,
    action: 'disconnect', actionLabel: 'Disconnect', ariaLabel: 'Disconnect Whoop'});
  const apple = rows.find((r) => r.id === 'apple_watch');
  assert.equal(apple.status, 'Not connected');
  assert.equal(apple.actionLabel, 'Connect');
  assert.equal(apple.ariaLabel, 'Connect Apple Watch');
  assert.equal(portalRows(th, null)[0].actionLabel, 'เชื่อมต่อ');
});

test('Whoop and Apple Watch never say live, official or Roadmap; Garmin says export only for a real export', () => {
  const banned = /\blive\b|official|roadmap|สด|ทางการ|แผนในอนาคต/i;
  for (const lang of ['en', 'th']) {
    const h = HEALTH_DICTS[lang];
    for (const state of ['connected', 'disconnected']) {
      const all = PORTAL_IDS.map((id) => portal(id, {state}));
      for (const row of portalRows(h, all)) {
        const text = [row.name, row.status, row.actionLabel, row.ariaLabel].join(' ');
        if (row.id !== 'garmin') assert.doesNotMatch(text, banned, `${lang} ${row.id} ${state}`);
        assert.doesNotMatch(text, /export|ส่งออก/i, `${lang} ${row.id} ${state}: no export without a real export`);
      }
    }
    for (const key of ['portalConnected', 'portalNotConnected', 'portalExport', 'portalsNote', 'portalDemoOnly', 'introExport']) {
      assert.doesNotMatch(h[key], /official|roadmap|ทางการ|แผนในอนาคต/i, `${lang}.${key}`);
    }
    const garmin = portalRows(h, [exportGarmin])[0];
    assert.equal(garmin.status, h.portalExport);
    assert.equal(garmin.action, null);
  }
  assert.match(HEALTH_DICTS.en.portalExport, /Garmin personal data export/);
  assert.match(HEALTH_DICTS.th.portalExport, /ไฟล์ส่งออก/);
});

test('the intro and sample tag name the demo sources, and stay sample-labelled', () => {
  const en = HEALTH_DICTS.en, th = HEALTH_DICTS.th;
  assert.equal(healthIntro(en, 'en', null, 'caregiver'), en.intro);
  assert.equal(healthIntro(en, 'en', null, 'patient'), en.patientIntro);
  const on = [portal('whoop', {state: 'connected'}), portal('apple_watch', {state: 'connected'})];
  assert.deepEqual(demoConnected(on).map((p) => p.id), ['whoop', 'apple_watch']);
  assert.equal(healthIntro(en, 'en', on, 'caregiver'), 'Whoop and Apple Watch connected for the demo. The readings below are sample data, not from a real device.');
  assert.match(healthIntro(en, 'en', on, 'patient'), /sample data, not from your watch/);
  assert.match(healthIntro(th, 'th', on, 'caregiver'), /ข้อมูลตัวอย่าง/);
  assert.match(healthIntro(th, 'th', on, 'patient'), /ข้อมูลตัวอย่าง/);
  assert.equal(shownAsLine(en, 'en', null), null);
  assert.equal(shownAsLine(en, 'en', [portal('whoop', {state: 'connected'})]), 'Shown as Whoop (demo)');
  assert.equal(healthIntro(en, 'en', [exportGarmin], 'caregiver'), en.introExport);
  assert.deepEqual(demoConnected([exportGarmin]), []);
});

test('a 404 toggle (demo mode off) is a calm demo note; other failures are a quiet try-again', () => {
  assert.equal(portalNote(404), 'demo_only');
  assert.equal(portalNote(500), 'failed');
  assert.equal(portalNote(0), 'failed');
  assert.equal(portalNoteText(HEALTH_DICTS.en, 'demo_only'), 'Available in the demo. Nothing was changed.');
  assert.ok(portalNoteText(HEALTH_DICTS.th, 'demo_only').includes('เดโม'));
  assert.equal(portalNoteText(HEALTH_DICTS.en, null), null);
});

test('both hosts pass the portal toggle into the shared props-driven cards', () => {
  for (const [file, who] of [['../components/caregiver/Health.tsx', 'caregiver'], ['../components/entry/PatientHealth.tsx', 'patient']]) {
    const src = read(file);
    assert.match(src, /import \{ useHealthPortals \} from '..\/health\/useHealthPortals'/, file);
    assert.match(src, /const \{ portals, busy, note, toggle \} = useHealthPortals\(\);/, file);
    assert.match(src, /portals=\{portals\}/, file);
    assert.match(src, /onTogglePortal=\{toggle\}/, file);
    assert.match(src, /portalBusy=\{busy\}/, file);
    assert.match(src, /portalNote=\{note\}/, file);
    assert.match(src, new RegExp(`healthIntro\\(h, lang, portals, '${who}'\\)`), file);
    assert.doesNotMatch(src, /onConnectGarmin|garmin=\{/, file);
  }
  const cards = read('../components/health/HealthCards.tsx');
  assert.doesNotMatch(cards, /useApp|apiFetch|useHealthPortals/, 'the cards take props only');
  assert.match(cards, /onTogglePortal: \(id: HealthPortalId\) => void;/, 'the toggle is required, so every host wires it');
  assert.match(cards, /onClick=\{\(\) => onTogglePortal\(r\.id\)\}/);
  assert.doesNotMatch(cards, /disabled=\{!clickable\}|hz-roadmap/, 'no inert Roadmap buttons left');
  assert.match(cards, /import '.\/portals\.css';/);
  const hook = read('../components/health/useHealthPortals.ts');
  assert.match(hook, /paths\.healthPortal\(PATIENT_ID, id, action\), \{ method: 'POST' \}/);
  assert.match(hook, /portalNote\(e instanceof ApiError \? e\.status : 0\)/);
});

test('layout order: live heart rate, then the 7-day sample under one heading, then one compact connect group', () => {
  const cards = read('../components/health/HealthCards.tsx');
  const hr = cards.indexOf('id="hz-hr"'), week = cards.indexOf('id="hz-week"'), connect = cards.indexOf('id="hz-connect"');
  assert.ok(hr > 0 && hr < week && week < connect);
  assert.equal(cards.split('<SampleTag').length - 1, 2, 'one sample tag on the live card and one for the week, not one per card');
  const css = read('../components/health/portals.css');
  assert.match(css, /\.hz-portal-row\{[^}]*min-height:64px/);
  assert.match(css, /\.hz-portal-btn\{[^}]*min-height:56px/);
});
