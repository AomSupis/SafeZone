import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  TAB_IDS, TAB_LABELS, TAB_BAR_LABEL, isTabId, caregiverTab, caregiverRoot, caregiverSelect,
  PATIENT_START, patientSelect, patientTalk, patientLeaveConversation, patientActiveTab, patientBarVisible,
} from '../lib/tabs.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const root = (name) => ({name});

test('both apps use the same four tabs, labelled in English and Thai', () => {
  assert.deepEqual([...TAB_IDS], ['home', 'health', 'updates', 'settings']);
  for (const lang of ['en', 'th']) {
    assert.deepEqual(Object.keys(TAB_LABELS[lang]).sort(), [...TAB_IDS].sort());
    for (const id of TAB_IDS) assert.ok(TAB_LABELS[lang][id].trim().length > 0);
    assert.ok(TAB_BAR_LABEL[lang].length > 0);
  }
  assert.equal(TAB_LABELS.en.updates, 'Updates');
  assert.match(TAB_LABELS.th.updates, /อัปเดต/);
  assert.ok(isTabId('health') && !isTabId('checkins') && !isTabId(undefined));
});

test('every caregiver screen belongs to a tab, and the roots round-trip', () => {
  const context = read('../components/caregiver/context.ts');
  const names = [...context.slice(context.indexOf('export type Screen'), context.indexOf('export type Ctx')).matchAll(/name: '([a-z-]+)'/g)].map((m) => m[1]);
  assert.ok(names.length >= 15, names.join());
  for (const name of names) assert.ok(TAB_IDS.includes(caregiverTab(name)), name);
  assert.equal(caregiverTab('home'), 'home');
  for (const name of ['history', 'call', 'share', 'alert', 'care-reports']) assert.equal(caregiverTab(name), 'home', name);
  assert.equal(caregiverTab('health'), 'health');
  assert.equal(caregiverTab('checkins'), 'updates');
  for (const name of ['settings', 'who', 'zones', 'place', 'contacts', 'outings', 'outing']) assert.equal(caregiverTab(name), 'settings', name);
  for (const tab of TAB_IDS) assert.equal(caregiverTab(caregiverRoot(tab)), tab);
  assert.equal(caregiverTab('something-new'), 'home');
});

test('tapping a caregiver tab shows that tab alone; tapping the current root does nothing', () => {
  const deep = [{name: 'home'}, {name: 'settings'}, {name: 'zones'}];
  assert.deepEqual(caregiverSelect(deep, 'settings', root), [{name: 'settings'}]);
  assert.deepEqual(caregiverSelect(deep, 'home', root), [{name: 'home'}]);
  assert.deepEqual(caregiverSelect(deep, 'updates', root), [{name: 'checkins'}]);
  const atRoot = [{name: 'health'}];
  assert.equal(caregiverSelect(atRoot, 'health', root), atRoot);
  assert.deepEqual(caregiverSelect([{name: 'alert', key: 'zone-1'}], 'home', root), [{name: 'home'}]);
  const again = caregiverSelect(caregiverSelect(deep, 'health', root), 'health', root);
  assert.deepEqual(again, [{name: 'health'}]);
});

test('patient tabs: selecting leaves the conversation, the conversation belongs to Home and hides the bar', () => {
  let s = PATIENT_START;
  assert.deepEqual(s, {tab: 'home', conversation: false});
  assert.ok(patientBarVisible(s) && patientActiveTab(s) === 'home');
  s = patientTalk(patientSelect(s, 'updates'));
  assert.deepEqual(s, {tab: 'home', conversation: true});
  assert.ok(!patientBarVisible(s));
  assert.equal(patientActiveTab(s), 'home');
  assert.equal(patientTalk(s), s);
  assert.deepEqual(patientLeaveConversation(s), {tab: 'home', conversation: false});
  assert.deepEqual(patientSelect(s, 'home'), {tab: 'home', conversation: false});
  assert.deepEqual(patientSelect(s, 'health'), {tab: 'health', conversation: false});
  const health = patientSelect(PATIENT_START, 'health');
  assert.equal(patientSelect(health, 'health'), health);
  for (const tab of TAB_IDS) assert.equal(patientActiveTab(patientSelect(PATIENT_START, tab)), tab);
});
