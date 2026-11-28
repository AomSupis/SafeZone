import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('no stray controls are left behind: the tabs own Health, Updates and the language toggle', () => {
  const home = read('../components/caregiver/Home.tsx');
  assert.doesNotMatch(home, /name: 'health'/);
  assert.doesNotMatch(home, /name: 'checkins'/);
  assert.doesNotMatch(home, /name: 'settings'/);
  assert.doesNotMatch(home, /LangToggle/);
  const demo = read('../components/entry/DemoHome.tsx');
  assert.doesNotMatch(demo, /sz-patient-action/);
  assert.doesNotMatch(demo, /<LanguageSwitch/);
  for (const file of ['../components/checkins/CheckInFeed.tsx', '../components/entry/PatientHealth.tsx', '../components/companion/CompanionChat.tsx', '../components/companion/CaregiverReports.tsx', '../components/companion/ConversationDetail.tsx']) {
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
