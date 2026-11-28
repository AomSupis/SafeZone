import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DICTS} from '../lib/caregiver/i18n.ts';
import {attachedHelpAlert, bellAlerts, isActNow, outingAlerts, pendingApiAlert} from '../lib/caregiver/bell.ts';
import {homeBanner} from '../lib/caregiver/home-banner.ts';
import {outingAlertSpecs} from '../lib/caregiver/outings.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const t = DICTS.en;

const apiAlert = (over = {}) => ({
  id: 1, patient_id: 'demo', location_id: 10, timestamp: '2026-11-28T10:00:00Z', message: 'Left the safe zone', acknowledged_at: null, kind: 'zone', ...over,
});
const outing = (over = {}) => ({
  id: 'o1', title: 'Lunch', place_name: "Tom's house", latitude: 0, longitude: 0, radius_m: 150, repeat: 'once', tz: 'Asia/Bangkok',
  companion_name: 'Priya', companion_token: 't', companion_connected: false, checkin_interval_min: 30, travel_min: 30,
  occurrence_start: '2026-11-29T05:00:00+00:00', start: '2026-11-29T05:00:00+00:00', end: '2026-11-29T08:00:00+00:00',
  opens_at: '', closes_at: '', phase: 'at_destination', zone_open: true, travel_active: false, travel_until: null,
  checkin: null, help: null, last_response: null, ...over,
});
// What activeAlerts derives for a detour and for an old fix.
const detour = {kind: 'route', key: 'route-2026-11-28T10:00:00Z', since: '2026-11-28T10:00:00Z', distanceM: 180};
const stale = {kind: 'signal', key: 'signal-42', since: '2026-11-28T09:00:00Z'};

test('a detour or an old fix alone: the bell is empty and Home has no banner', () => {
  for (const only of [[detour], [stale], [detour, stale]]) {
    assert.deepEqual(bellAlerts(only), []);
    assert.equal(homeBanner(t, bellAlerts(only)), null);
  }
  assert.equal(isActNow(detour), false);
  assert.equal(isActNow(stale), false);
});

test('zone, heart rate and care help from the API are act-now and show the banner', () => {
  const cases = [
    [apiAlert({kind: 'zone'}), 'zone', t.zoneTitle],
    [apiAlert({kind: 'heart_rate', message: 'Heart rate 128 bpm'}), 'health', t.healthTitle],
    [apiAlert({kind: undefined, message: 'Sample heart-rate alert: 130 bpm'}), 'health', t.healthTitle],
    [apiAlert({kind: 'care_help', message: 'She said she needs help'}), 'carehelp', t.careHelpTitle],
  ];
  for (const [api, kind, title] of cases) {
    const item = pendingApiAlert([api]);
    assert.equal(item.kind, kind);
    const bell = bellAlerts([item, detour, stale]);
    assert.deepEqual(bell.map((a) => a.kind), [kind], 'the soft kinds are dropped, the act-now one stays');
    assert.deepEqual(homeBanner(t, bell), {key: `${kind}-1`, title, more: 0});
  }
});

test('outing help, can\'t see her, missed check-in, late and overdue are act-now and show the banner', () => {
  const specs = outingAlertSpecs([
    outing({id: 'a', checkin: {due_at: '2026-11-29T06:00:00+00:00', status: 'missed'}}),
    outing({id: 'b', help: 'need_help', last_response: {kind: 'need_help', at: '2026-11-29T06:10:00+00:00'}}),
    outing({id: 'c', phase: 'not_arrived', travel_until: '2026-11-29T04:40:00+00:00'}),
    outing({id: 'd', phase: 'overdue'}),
  ]);
  const bell = bellAlerts([detour, ...outingAlerts(specs, new Set()), stale]);
  assert.deepEqual(bell.map((a) => a.kind), ['help', 'late', 'overdue', 'checkin']);
  assert.deepEqual(homeBanner(t, bell), {key: bell[0].key, title: t.helpTitle('Priya'), more: 3});

  // "I can't see her" from the companion is a request for help: act-now.
  const lost = outingAlerts(outingAlertSpecs([outing({help: 'cannot_see', last_response: {kind: 'cannot_see', at: 'T1'}})]), new Set());
  assert.deepEqual(bellAlerts(lost).map((a) => a.kind), ['help']);
  assert.equal(homeBanner(t, bellAlerts(lost)).title, t.lostTitle('Priya'));
});

test('acknowledged, Found or handled alerts leave the bell', () => {
  // Acknowledge (or Found, which acknowledges every open alert) sets acknowledged_at.
  assert.equal(pendingApiAlert([apiAlert({acknowledged_at: '2026-11-28T10:05:00Z'})]), null);
  assert.deepEqual(bellAlerts([pendingApiAlert([apiAlert({acknowledged_at: '2026-11-28T10:05:00Z'})]), detour].filter(Boolean)), []);
  // The next unacknowledged one takes its place.
  const next = pendingApiAlert([apiAlert({acknowledged_at: '2026-11-28T10:05:00Z'}), apiAlert({id: 2, kind: 'heart_rate'})]);
  assert.equal(next.key, 'health-2');
  // Handled outing alerts are dismissed by key.
  const specs = outingAlertSpecs([outing({checkin: {due_at: '2026-11-29T06:00:00+00:00', status: 'missed'}})]);
  assert.deepEqual(outingAlerts(specs, new Set([specs[0].key])), []);
  assert.equal(homeBanner(t, bellAlerts(outingAlerts(specs, new Set([specs[0].key])))), null);
  // Found also writes acknowledged_at onto the open alerts in the client copy.
  assert.match(read('../lib/caregiver/data.ts'), /alerts: d\.alerts\.map\(\(a\) => \(a\.acknowledged_at \? a : \{ \.\.\.a, acknowledged_at: updated\.found_at \}\)\)/);
});

test('the bell, the Home banner and the Home badge all read the act-now list', () => {
  const app = read('../components/caregiver/CaregiverApp.tsx');
  assert.match(app, /const alerts = useMemo\(\(\) => bellAlerts\(activeAlerts\(data, now, dismissed\)\)/);
  assert.match(app, /badges=\{\{ home: alerts\.length \}\}/);
  const home = read('../components/caregiver/Home.tsx');
  assert.match(home, /const \{[^}]*alerts[^}]*\} = useApp\(\)/);
  assert.match(home, /homeBanner\(t, alerts\)/);
  assert.match(home, /go\(\{ name: 'alert', key: alerts\[0\]\?\.key \?\? null \}\)/);
  // A detour or signal key opened from an old link finds nothing and shows the empty state.
  const screen = read('../components/caregiver/Alerts.tsx');
  assert.match(screen, /const pick = \(key: string \| null \| undefined\) => \(key \? alerts\.find\(\(a\) => a\.key === key\) : alerts\[0\]\)/);
  assert.match(screen, /if \(!alert\) return <div className="cg-page"><BackBar label=\{t\.backToMap\} \/><p className="cg-p cg-empty">\{t\.noAlerts\}<\/p><\/div>/);
});

const incident = (over = {}) => ({
  id: 7, patient_id: 'demo', alert_id: 1, status: 'open', stage: 'replied', state: 'replied',
  opened_at: '2026-11-28T10:00:00Z', found_at: null, found_by: null, call_due_at: null, call_after_s: 300, mock: true,
  allowed_actions: ['reply', 'found'],
  steps: [
    {kind: 'line', at: '2026-11-28T10:00:00Z', delivery: 'mock', note: 'LINE', by: null, deliveries: []},
    {kind: 'reply', at: '2026-11-28T10:02:00Z', delivery: null, note: 'dashboard replied', by: 'dashboard', deliveries: []},
    {kind: 'care_help', at: '2026-11-28T10:03:00Z', delivery: 'mock', note: 'she asked for help', by: null, deliveries: []},
  ],
  ...over,
});

test('help attached to an acknowledged incident shows a bell row; a repeat does not add another', () => {
  const acked = apiAlert({acknowledged_at: '2026-11-28T10:02:00Z'});
  const row = attachedHelpAlert([acked], [incident()]);
  assert.equal(row.kind, 'carehelp');
  assert.equal(row.key, 'carehelp-incident-7');
  assert.equal(row.since, '2026-11-28T10:03:00Z');
  const bell = bellAlerts([pendingApiAlert([acked]), row].filter(Boolean));
  assert.deepEqual(bell.map((a) => a.kind), ['carehelp']);
  assert.equal(homeBanner(t, bell).key, 'carehelp-incident-7');
  // Idempotent: one row per open incident, gone once dismissed or the incident is Found.
  assert.equal(attachedHelpAlert([acked], [incident(), incident({id: 7})]).key, 'carehelp-incident-7');
  assert.equal(attachedHelpAlert([acked], [incident()], new Set(['carehelp-incident-7'])), null);
  assert.equal(attachedHelpAlert([acked], [incident({status: 'found', state: 'found'})]), null);
});

test('attached help stays out of the bell while the original alert is still unacked, or when a care_help alert already exists', () => {
  assert.equal(attachedHelpAlert([apiAlert()], [incident()]), null);
  const own = apiAlert({id: 2, kind: 'care_help', acknowledged_at: null});
  assert.equal(attachedHelpAlert([apiAlert({acknowledged_at: 'T'}), own], [incident({alert_id: 1})]), null);
});
