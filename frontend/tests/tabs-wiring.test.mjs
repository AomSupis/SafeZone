import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('no stray controls are left behind: the tabs own Health, Story and the language toggle', () => {
  const home = read('../components/caregiver/Home.tsx');
  assert.doesNotMatch(home, /name: 'health'/);
  assert.doesNotMatch(home, /name: 'checkins'/);
  assert.doesNotMatch(home, /name: 'story'/);
  assert.doesNotMatch(home, /name: 'settings'/);
  assert.doesNotMatch(home, /LangToggle/);
  const demo = read('../components/entry/DemoHome.tsx');
  assert.doesNotMatch(demo, /sz-patient-action/);
  assert.doesNotMatch(demo, /<LanguageSwitch/);
  for (const file of ['../components/checkins/CheckInFeed.tsx', '../components/entry/PatientHealth.tsx', '../components/companion/CompanionChat.tsx', '../components/caregiver/Timeline.tsx']) {
    assert.doesNotMatch(read(file), /<LanguageSwitch/, file);
  }
  assert.match(read('../components/caregiver/Settings.tsx'), /<LangToggle/);
  assert.match(read('../components/entry/PatientSettings.tsx'), /<LanguageSwitch/);
});

test('both apps render the one shared TabBar, with navigation semantics', () => {
  assert.match(read('../components/caregiver/CaregiverApp.tsx'), /import TabBar from '..\/nav\/TabBar'/);
  assert.match(read('../components/entry/DemoHome.tsx'), /import TabBar from '..\/nav\/TabBar'/);
  const bar = read('../components/nav/TabBar.tsx');
  assert.match(bar, /<nav /);
  assert.match(bar, /aria-current=\{isActive \? 'page' : undefined\}/);
  assert.match(bar, /aria-label=\{label\}/);
  const css = read('../app/tabbar.css');
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /min-height:\s*64px/);
});

test('each app passes its own tabs: five for the caregiver, four (no Timeline) for the patient', () => {
  const bar = read('../components/nav/TabBar.tsx');
  assert.match(bar, /\{tabs\.map\(/);
  assert.doesNotMatch(bar, /import \{[^}]*TAB_IDS[^}]*\} from/, 'the bar renders the list it is given, not a shared list');
  assert.match(bar, /\btimeline: <Svg>/);
  assert.match(bar, /\bstory: <Svg>/);
  assert.doesNotMatch(bar, /\bupdates:/);
  assert.match(read('../app/tabbar.css'), /ul\[data-count="5"\]\{grid-template-columns:repeat\(5,/);

  const app = read('../components/caregiver/CaregiverApp.tsx');
  assert.match(app, /<TabBar [^>]*tabs=\{CAREGIVER_TAB_IDS\}/);
  assert.match(app, /screen\.name === 'timeline' && <Timeline \/>/);
  assert.match(app, /screen\.name === 'story' && <CheckInFeed\/>/);
  assert.doesNotMatch(app, /'checkins'/);

  const demo = read('../components/entry/DemoHome.tsx');
  assert.match(demo, /<TabBar [^>]*tabs=\{PATIENT_TAB_IDS\}/);
  assert.doesNotMatch(demo, /CAREGIVER_TAB_IDS|'timeline'|'updates'/);
  assert.match(demo, /tab === 'story' \? <div className="sz-patient sz-patient-checkins"><CheckInFeed author=\{session\}\/>/);
});

test('the patient conversation hides the bar and its Back returns to Home', () => {
  const demo = read('../components/entry/DemoHome.tsx');
  assert.match(demo, /\{patientBarVisible\(state\) && <TabBar /);
  assert.match(demo, /<CompanionChat person=\{session\} onBack=\{\(\) => setState\(patientLeaveConversation\)\}\/>/);
});

test('the Timeline root reads the timeline API itself; the old History and Conversation history screens are gone', () => {
  const timeline = read('../components/caregiver/Timeline.tsx');
  assert.match(timeline, /paths\.timeline\(PATIENT_ID, \{ filter, tz: PATIENT_TZ \}\)/);
  assert.doesNotMatch(timeline, /name: 'history'|care-reports/);
  const app = read('../components/caregiver/CaregiverApp.tsx');
  assert.doesNotMatch(app, /'history'|care-reports|CaregiverReports|import History/);
});
