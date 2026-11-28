import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appUrl, buttonTap, caregiverNotices, companions, previewText} from '../lib/demo/line-chat.ts';

const card = (id, who, at) => ({id, at, side: 'companion', who, direction: 'bot', outing_id: 'o', token: 'tok',
  message: {type: 'template', altText: 'Is Mum okay?', template: {type: 'buttons', text: 'Is Mum okay?\nSaturday merit-making. One tap is enough.',
    actions: [{type: 'postback', label: 'All fine', data: 'a=ok&t=tok'}, {type: 'postback', label: 'I need a hand', data: 'a=need_help&t=tok'}]}}});
const family = (id, text, at) => ({id, at, side: 'family', who: 'Nok', direction: 'bot', outing_id: 'o', token: 'tok', message: {type: 'text', text}});

test('a card button carries its action and outing', () => {
  const c = card(1, 'Nam', '2026-11-28T03:00:00Z');
  assert.deepEqual(buttonTap(c.message.template.actions[1]), {action: 'need_help', token: 'tok'});
  assert.equal(buttonTap({type: 'uri', label: 'Open'}), null);
  assert.equal(previewText(c.message), 'Is Mum okay?');
});

test('companions are listed most recent first, once each', () => {
  const log = [card(1, 'Nam', 'x'), card(2, 'Yai Boon', 'x'), card(3, 'Nam', 'x'), family(4, 'hi', 'x')];
  assert.deepEqual(companions(log), ['Nam', 'Yai Boon']);
});

test('caregiver notifications: open SafeZone alerts and LINE notices to the family, newest first', () => {
  const alerts = [{key: 'zone-1', since: '2026-11-28T03:00:00Z'}];
  const log = [card(1, 'Nam', '2026-11-28T02:00:00Z'), family(2, 'URGENT 10:05 Nam needs a hand with Mum.', '2026-11-28T03:05:00Z')];
  const notes = caregiverNotices(alerts, () => 'Mum left the safe zone', log);
  assert.deepEqual(notes.map((n) => [n.app, n.body]), [['line', 'URGENT 10:05 Nam needs a hand with Mum.'], ['safezone', 'Mum left the safe zone']]);
  assert.equal(notes[1].alertKey, 'zone-1');
});

test('the SafeZone app opens on the caregiver app, at the alert a notification is about', () => {
  assert.equal(appUrl(), '/caregiver?preview=1');
  assert.equal(appUrl('help-a-2026-11-28T00:39:44+00:00'), '/caregiver/alerts/help-a-2026-11-28T00%3A39%3A44%2B00%3A00?preview=1');
});
