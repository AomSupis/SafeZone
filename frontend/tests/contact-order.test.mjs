import {test} from 'node:test';
import assert from 'node:assert/strict';
import {moveContact, contactDropIndex} from '../lib/caregiver/contact-order.ts';

test('moving a contact preserves all others in order and does not mutate the saved list', () => {
  const original = Object.freeze(['first', 'second', 'third', 'fourth']);
  assert.deepEqual(moveContact(original, 0, 3), ['second', 'third', 'fourth', 'first']);
  assert.deepEqual(moveContact(original, 3, 1), ['first', 'fourth', 'second', 'third']);
  assert.deepEqual(original, ['first', 'second', 'third', 'fourth']);
  assert.deepEqual(moveContact(original, -1, 1), original);
  assert.deepEqual(moveContact(original, 0, 4), original);
  assert.deepEqual(moveContact(original, 1, 1), original);
});

test('drop targets use row midpoints in either direction and clamp outside the list', () => {
  const rows = [50, 150, 250];
  assert.equal(contactDropIndex(-20, rows, 0), 0);
  assert.equal(contactDropIndex(100, rows, 0), 0);
  assert.equal(contactDropIndex(180, rows, 0), 1);
  assert.equal(contactDropIndex(400, rows, 0), 2);
  assert.equal(contactDropIndex(-20, rows, 2), 0);
  assert.equal(contactDropIndex(100, rows, 2), 1);
  assert.equal(contactDropIndex(300, rows, 2), 2);
  assert.equal(contactDropIndex(150, rows, 1), 1);
  assert.equal(contactDropIndex(50, [50], 0), 0);
});
