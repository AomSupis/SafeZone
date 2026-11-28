import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parentsOf, pathToScreen, screenToPath, TOP_LEVEL} from '../lib/caregiver/routes.ts';

const screens = [
  {name: 'home'}, {name: 'timeline'}, {name: 'share'}, {name: 'settings'}, {name: 'who'}, {name: 'zones'},
  {name: 'place'}, {name: 'contacts'}, {name: 'outings'}, {name: 'outing', id: null}, {name: 'outing', id: 'abc123'},
  {name: 'alert', key: null}, {name: 'alert', key: 'help-abc123-2026-11-28T00:39:44+00:00'},
  {name: 'call', at: '2026-11-28T00:39:44.000Z'},
  {name: 'health'}, {name: 'story'},
];

test('every screen survives a round trip through its URL', () => {
  for (const s of screens) {
    const url = new URL(screenToPath(s), 'http://x');
    assert.deepEqual(pathToScreen(url.pathname, url.search), s, screenToPath(s));
  }
});

test('alert keys with colons and plus signs are encoded', () => {
  const path = screenToPath({name: 'alert', key: 'help-a-2026-11-28T00:39:44+00:00'});
  assert.equal(path, '/caregiver/alerts/help-a-2026-11-28T00%3A39%3A44%2B00%3A00');
});

test('readable paths for the main screens', () => {
  assert.equal(screenToPath({name: 'home'}), '/caregiver');
  assert.equal(screenToPath({name: 'zones'}), '/caregiver/settings/zones');
  assert.equal(screenToPath({name: 'outing', id: null}), '/caregiver/outings/new');
});

test('unknown paths are not screens, and every top-level path is served', () => {
  assert.equal(pathToScreen('/caregiver/nope'), null);
  assert.equal(pathToScreen('/caregiver/settings/nope'), null);
  assert.equal(pathToScreen('/caregiver/alerts/a/b'), null);
  assert.equal(pathToScreen('/settings'), null);
  for (const s of screens) {
    const first = screenToPath(s).split(/[/?]/)[2];
    if (first) assert.ok(TOP_LEVEL.has(first), first);
  }
});

test('a deep link puts the screens underneath first, Home at the bottom', () => {
  assert.deepEqual(parentsOf({name: 'home'}), []);
  assert.deepEqual(parentsOf({name: 'outing', id: 'x'}), [{name: 'home'}, {name: 'outings'}]);
  assert.deepEqual(parentsOf({name: 'outing', id: null}), [{name: 'home'}, {name: 'outings'}]);
  assert.deepEqual(parentsOf({name: 'outings'}), [{name: 'home'}]);
  assert.deepEqual(parentsOf({name: 'zones'}), [{name: 'home'}, {name: 'settings'}]);
  assert.deepEqual(parentsOf({name: 'alert', key: null}), [{name: 'home'}]);
});

test('older Updates and History links open Story and Timeline', () => {
  assert.deepEqual(pathToScreen('/caregiver/history'), {name: 'timeline'});
  assert.deepEqual(pathToScreen('/caregiver/updates'), {name: 'story'});
  assert.deepEqual(pathToScreen('/caregiver/updates/reports'), {name: 'timeline'});
  assert.equal(screenToPath({name: 'timeline'}), '/caregiver/timeline');
  assert.equal(screenToPath({name: 'story'}), '/caregiver/story');
});
