import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newlyFound} from '../lib/demo/found.ts';

test('B2: the first poll is a baseline and never moves her', () => {
  const first = newlyFound(null, [{id: 3, status: 'found'}]);
  assert.deepEqual(first.fresh, []);
  assert.deepEqual([...first.seen], [3]);
});

test('B2: an incident that goes to Found is reported once', () => {
  const open = newlyFound(new Set(), []);
  assert.deepEqual(open.fresh, []);
  const found = newlyFound(open.seen, [{id: 7, status: 'found'}, {id: 6, status: 'open'}]);
  assert.deepEqual(found.fresh, [7]);
  assert.deepEqual(newlyFound(found.seen, [{id: 7, status: 'found'}]).fresh, []);
});

test('B2: an id reused after a demo reset counts as new again', () => {
  let state = newlyFound(null, [{id: 1, status: 'found'}]);
  state = newlyFound(state.seen, []);                 // reset deleted every incident
  assert.deepEqual(newlyFound(state.seen, [{id: 1, status: 'found'}]).fresh, [1]);
});

test('B2: the console stops the walk and places Mum Home when Found arrives', () => {
  const src = readFileSync(new URL('../components/demo/DemoConsole.tsx', import.meta.url), 'utf8');
  const at = src.indexOf('newlyFound(foundIds.current');
  assert.ok(at > 0, 'the poll must check for a newly Found incident');
  const block = src.slice(at, src.indexOf('// Event log from changes'));
  assert.ok(block.includes('scenario.current = null') && block.includes('place(HOME)'));
  assert.ok(src.includes('/incidents?status=found'));
});
