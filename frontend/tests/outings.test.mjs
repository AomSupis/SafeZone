import {test} from 'node:test';
import assert from 'node:assert/strict';
import {zonedIso, zonedParts, outingAlertSpecs, currentOuting, upcomingOutings, companionPhone} from '../lib/caregiver/outings.ts';

const outing = (over = {}) => ({
  id: 'o1', title: 'Lunch', place_name: "Tom's house", latitude: 0, longitude: 0, radius_m: 150, repeat: 'once', tz: 'Asia/Bangkok',
  companion_name: 'Priya', companion_token: 't', companion_connected: false, checkin_interval_min: 30, travel_min: 30,
  occurrence_start: '2026-11-29T05:00:00+00:00', start: '2026-11-29T05:00:00+00:00', end: '2026-11-29T08:00:00+00:00',
  opens_at: '', closes_at: '', phase: 'at_destination', zone_open: true, travel_active: false, travel_until: null,
  checkin: null, help: null, last_response: null, ...over,
});

test('wall-clock times convert using the patient timezone, not the browser one', () => {
  assert.equal(zonedIso('2026-11-29', '12:00', 'Asia/Bangkok'), '2026-11-29T05:00:00.000Z');
  assert.equal(zonedIso('2026-11-29', '12:00', 'Europe/London'), '2026-11-29T12:00:00.000Z');
  assert.equal(zonedIso('2026-07-01', '12:00', 'Europe/London'), '2026-07-01T11:00:00.000Z');
  assert.deepEqual(zonedParts('2026-11-29T05:00:00.000Z', 'Asia/Bangkok'), {date: '2026-11-29', time: '12:00'});
});

test('the clocks-change day still maps to one real instant', () => {
  assert.equal(zonedIso('2026-10-25', '12:00', 'Europe/London'), '2026-10-25T12:00:00.000Z');
  assert.equal(zonedIso('2026-10-24', '12:00', 'Europe/London'), '2026-10-24T11:00:00.000Z');
});

test('only live outings raise alerts, most serious first', () => {
  const missed = outing({id: 'a', checkin: {due_at: '2026-11-29T06:00:00+00:00', status: 'missed'}});
  const help = outing({id: 'b', help: 'need_help', last_response: {kind: 'need_help', at: '2026-11-29T06:10:00+00:00'}});
  const late = outing({id: 'c', phase: 'not_arrived', travel_until: '2026-11-29T04:40:00+00:00'});
  const over = outing({id: 'd', phase: 'overdue'});
  const done = outing({id: 'e', phase: 'closed', help: 'need_help', last_response: {kind: 'need_help', at: 'x'}});
  assert.deepEqual(outingAlertSpecs([missed, over, late, help, done]).map((a) => a.kind), ['help', 'late', 'overdue', 'checkin']);
  assert.equal(outingAlertSpecs([done]).length, 0);
});

test('a help request replaces the missed-check-in alert and keys change per event', () => {
  const o = outing({help: 'cannot_see', checkin: {due_at: 'd', status: 'missed'}, last_response: {kind: 'cannot_see', at: 'T1'}});
  const specs = outingAlertSpecs([o]);
  assert.deepEqual(specs.map((a) => a.kind), ['help']);
  assert.notEqual(specs[0].key, outingAlertSpecs([{...o, last_response: {kind: 'cannot_see', at: 'T2'}}])[0].key);
});

test('current and upcoming outings', () => {
  const soon = outing({id: 's', phase: 'upcoming', start: '2026-12-01T05:00:00+00:00'});
  const later = outing({id: 'l', phase: 'upcoming', start: '2026-12-08T05:00:00+00:00'});
  assert.equal(currentOuting([soon, outing()])?.id, 'o1');
  assert.equal(currentOuting([soon]), null);
  assert.deepEqual(upcomingOutings([later, soon]).map((o) => o.id), ['s', 'l']);
});

test('the companion is matched by name, ignoring case', () => {
  const people = [{name: 'Tom', phone: '1'}, {name: 'Priya', phone: '2'}];
  assert.equal(companionPhone(' priya ', people), '2');
  assert.equal(companionPhone('', people), null);
  assert.equal(companionPhone('Sam', people), null);
});
