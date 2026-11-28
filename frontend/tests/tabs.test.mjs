import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  CAREGIVER_TAB_IDS, PATIENT_TAB_IDS, TAB_LABELS, TAB_BAR_LABEL, isCaregiverTabId, isPatientTabId, caregiverTab, caregiverRoot, caregiverSelect,
  PATIENT_START, patientSelect, patientTalk, patientLeaveConversation, patientActiveTab, patientBarVisible,
} from '../lib/tabs.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const root = (name) => ({name});

test('the caregiver bar is Home, Timeline, Story, Health, Settings; the patient bar has no Timeline', () => {
  assert.deepEqual([...CAREGIVER_TAB_IDS], ['home', 'timeline', 'story', 'health', 'settings']);
  assert.deepEqual([...PATIENT_TAB_IDS], ['home', 'story', 'health', 'settings']);
  assert.ok(!PATIENT_TAB_IDS.includes('timeline'));
  assert.ok(isCaregiverTabId('timeline') && !isPatientTabId('timeline'));
  assert.ok(isPatientTabId('story') && !isCaregiverTabId('updates') && !isPatientTabId('updates') && !isCaregiverTabId('checkins') && !isCaregiverTabId(undefined));
});

test('every tab is labelled in English and Thai', () => {
  for (const lang of ['en', 'th']) {
    assert.deepEqual(Object.keys(TAB_LABELS[lang]).sort(), [...CAREGIVER_TAB_IDS].sort());
    for (const id of CAREGIVER_TAB_IDS) assert.ok(TAB_LABELS[lang][id].trim().length > 0);
    assert.ok(TAB_BAR_LABEL[lang].length > 0);
  }
  assert.deepEqual(CAREGIVER_TAB_IDS.map((id) => TAB_LABELS.en[id]), ['Home', 'Timeline', 'Story', 'Health', 'Settings']);
  assert.deepEqual(CAREGIVER_TAB_IDS.map((id) => TAB_LABELS.th[id]), ['หน้าหลัก', 'ไทม์ไลน์', 'เรื่องราว', 'สุขภาพ', 'ตั้งค่า']);
  assert.deepEqual(PATIENT_TAB_IDS.map((id) => TAB_LABELS.en[id]), ['Home', 'Story', 'Health', 'Settings']);
  assert.deepEqual(PATIENT_TAB_IDS.map((id) => TAB_LABELS.th[id]), ['หน้าหลัก', 'เรื่องราว', 'สุขภาพ', 'ตั้งค่า']);
});

test('every caregiver screen belongs to a tab, and the roots round-trip', () => {
  const context = read('../components/caregiver/context.ts');
  const names = [...context.slice(context.indexOf('export type Screen'), context.indexOf('export type Ctx')).matchAll(/name: '([a-z-]+)'/g)].map((m) => m[1]);
  assert.ok(names.length >= 14, names.join());
  for (const tab of CAREGIVER_TAB_IDS) assert.ok(names.includes(caregiverRoot(tab)), tab);
  assert.ok(!names.includes('checkins'), 'the Story screen is called story');
  for (const name of names) assert.ok(CAREGIVER_TAB_IDS.includes(caregiverTab(name)), name);
  assert.equal(caregiverTab('home'), 'home');
  for (const name of ['call', 'alert', 'outings', 'outing']) assert.equal(caregiverTab(name), 'home', name);
  assert.equal(caregiverTab('share'), 'settings');
  assert.equal(caregiverTab('timeline'), 'timeline');
  assert.ok(!names.includes('history') && !names.includes('care-reports'), 'Timeline absorbed the walk history and conversation history screens');
  assert.equal(caregiverTab('story'), 'story');
  assert.equal(caregiverTab('checkins'), 'story', 'the legacy screen name still highlights Story');
  assert.equal(caregiverTab('health'), 'health');
  for (const name of ['settings', 'who', 'zones', 'place', 'contacts']) assert.equal(caregiverTab(name), 'settings', name);
  for (const tab of CAREGIVER_TAB_IDS) assert.equal(caregiverTab(caregiverRoot(tab)), tab);
  assert.equal(caregiverRoot('timeline'), 'timeline');
  assert.equal(caregiverRoot('story'), 'story');
  assert.equal(caregiverTab('something-new'), 'home');
});

test('tapping a caregiver tab shows that tab alone; tapping the current root does nothing', () => {
  const deep = [{name: 'home'}, {name: 'settings'}, {name: 'zones'}];
  assert.deepEqual(caregiverSelect(deep, 'settings', root), [{name: 'settings'}]);
  assert.deepEqual(caregiverSelect(deep, 'home', root), [{name: 'home'}]);
  assert.deepEqual(caregiverSelect(deep, 'story', root), [{name: 'story'}]);
  assert.deepEqual(caregiverSelect(deep, 'timeline', root), [{name: 'timeline'}]);
  assert.deepEqual(caregiverSelect([{name: 'timeline'}, {name: 'alert'}], 'timeline', root), [{name: 'timeline'}]);
  const atRoot = [{name: 'health'}];
  assert.equal(caregiverSelect(atRoot, 'health', root), atRoot);
  const atTimeline = [{name: 'timeline'}];
  assert.equal(caregiverSelect(atTimeline, 'timeline', root), atTimeline);
  assert.deepEqual(caregiverSelect([{name: 'alert', key: 'zone-1'}], 'home', root), [{name: 'home'}]);
  const again = caregiverSelect(caregiverSelect(deep, 'health', root), 'health', root);
  assert.deepEqual(again, [{name: 'health'}]);
});

test('patient tabs: selecting leaves the conversation, the conversation belongs to Home and hides the bar', () => {
  let s = PATIENT_START;
  assert.deepEqual(s, {tab: 'home', conversation: false});
  assert.ok(patientBarVisible(s) && patientActiveTab(s) === 'home');
  s = patientTalk(patientSelect(s, 'story'));
  assert.deepEqual(s, {tab: 'home', conversation: true});
  assert.ok(!patientBarVisible(s));
  assert.equal(patientActiveTab(s), 'home');
  assert.equal(patientTalk(s), s);
  assert.deepEqual(patientLeaveConversation(s), {tab: 'home', conversation: false});
  assert.ok(patientBarVisible(patientLeaveConversation(s)));
  assert.deepEqual(patientSelect(s, 'home'), {tab: 'home', conversation: false});
  assert.deepEqual(patientSelect(s, 'health'), {tab: 'health', conversation: false});
  assert.deepEqual(patientSelect(s, 'story'), {tab: 'story', conversation: false});
  const health = patientSelect(PATIENT_START, 'health');
  assert.equal(patientSelect(health, 'health'), health);
  for (const tab of PATIENT_TAB_IDS) assert.equal(patientActiveTab(patientSelect(PATIENT_START, tab)), tab);
});
