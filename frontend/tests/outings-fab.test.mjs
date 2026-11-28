import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('Plan outing is a floating button on Settings > Outings, sticky above the tab bar', () => {
  const outings = read('../components/caregiver/Outings.tsx');
  assert.match(outings, /className="cg-fab-wrap"/);
  assert.match(outings, /cg-btn cg-btn-primary cg-fab" onClick=\{\(\) => go\(\{ name: 'outing', id: null \}\)\}/);
  const screen = outings.slice(outings.indexOf('export function OutingsScreen'), outings.indexOf('function Seg<'));
  assert.doesNotMatch(screen, /className="cg-bottom"/, 'the list screen no longer ends with an in-flow button');
  const css = read('../app/outings-fab.css');
  assert.match(css, /\.cg-fab-wrap\{position:sticky;bottom:calc\(84px \+ env\(safe-area-inset-bottom/);
  assert.match(read('../app/layout.tsx'), /import '\.\/outings-fab\.css';/);
});

test('outing management stays off caregiver Home: Home only links to the Outings list', () => {
  const home = read('../components/caregiver/Home.tsx');
  assert.doesNotMatch(home, /cg-fab|name: 'outing', id: null/, 'no plan button or outing form on Home');
  assert.match(home, /go\(\{ name: 'outings' \}\)/);
});
