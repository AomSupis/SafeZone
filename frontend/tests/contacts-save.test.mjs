import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {DICTS} from '../lib/caregiver/i18n.ts';
import {ApiError} from '../lib/api.ts';
import {moveContact} from '../lib/caregiver/contact-order.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const code = ts.transpileModule(readFileSync(new URL('../components/caregiver/Contacts.tsx', import.meta.url), 'utf8'), {
  compilerOptions: {jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
}).outputText;

// Run the real component's event handlers with isolated state and an in-memory API.
// No requests are sent to the user's contacts database.
function editor(contacts = [], persist = async () => {}, lang = 'en') {
  const state = [];
  let cursor;
  const calls = [];
  const useState = (initial) => {
    const index = cursor++;
    if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
    return [state[index], (value) => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
  };
  const context = {t: DICTS[lang], data: {contacts, helperNote: ''}, saveContacts: async (list, note) => {
    calls.push(JSON.parse(JSON.stringify({list, note})));
    await persist();
  }};
  const module = {exports: {}};
  runInNewContext(code, {exports: module.exports, require: (name) => {
    if (name === 'react') return {useState};
    if (name === './context') return {useApp: () => context};
    if (name === './ui') return {BackBar: 'header'};
    if (name === './ContactList') return {default: 'contact-list'};
    if (name === '../../lib/caregiver/contact-order') return {moveContact};
    if (name === './Icons') return Object.fromEntries(['Down', 'Phone', 'Plus', 'ShieldPlain'].map((icon) => [icon, 'svg']));
    if (name === '../../lib/caregiver/config') return {EMERGENCY_NUMBER: '1669', telHref: (phone) => `tel:${phone}`};
    if (name === '../../lib/api') return {ApiError};
    return require(name);
  }});
  const nodes = () => {
    cursor = 0;
    const result = [];
    const walk = (node) => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== 'object') return;
      result.push(node);
      walk(node.props?.children);
    };
    walk(module.exports.default());
    return result;
  };
  const input = (id) => nodes().find((node) => node.props?.id === id);
  const buttons = () => nodes().filter((node) => node.type === 'button' && node.props.children === context.t.ecSave);
  return {
    calls, nodes, input, buttons,
    fill: (id, value) => input(id).props.onChange({target: {value}}),
    save: async () => { buttons()[0].props.onClick(); await new Promise(setImmediate); },
  };
}

const existing = {name: 'Nam', role: 'Family', phone: '12345', notes: ''};

test('one Save contacts action adds and persists the draft, then repeated save does not duplicate it', async () => {
  const view = editor([existing]);
  assert.equal(view.buttons().length, 1);
  view.fill('c-name', ' Mali ');
  view.fill('c-role', ' Nurse ');
  view.fill('c-phone', '+66 12345');
  view.fill('helper-note', ' Front door ');
  await view.save();
  assert.deepEqual(view.calls[0], {list: [existing, {name: 'Mali', role: 'Nurse', phone: '+66 12345', notes: ''}], note: 'Front door'});
  assert.equal(view.input('c-name').props.value, '');
  await view.save();
  assert.equal(view.calls[1].list.length, 2);
});

test('invalid new contact never reaches the API', async () => {
  const view = editor();
  view.fill('c-phone', '12345');
  await view.save();
  assert.equal(view.input('c-name').props['aria-invalid'], true);
  view.fill('c-name', 'Mali');
  view.fill('c-phone', 'wrong');
  await view.save();
  assert.equal(view.input('c-phone').props['aria-invalid'], true);
  assert.equal(view.calls.length, 0);
});

test('failed save keeps the draft and retry persists it once', async () => {
  let fail = true;
  const view = editor([existing], async () => { if (fail) throw new Error('offline'); });
  view.fill('c-name', 'Mali');
  view.fill('c-phone', '67890');
  await view.save();
  assert.equal(view.input('c-name').props.value, 'Mali');
  assert.ok(view.nodes().some((node) => node.props?.role === 'alert'));
  fail = false;
  await view.save();
  assert.equal(view.calls[1].list.length, 2);
  assert.equal(view.input('c-name').props.value, '');
});

test('save stays available at ten contacts and saves reordered contacts and helper notes without a new draft', async () => {
  const contacts = Array.from({length: 10}, (_, i) => ({...existing, name: `Contact ${i}`}));
  const view = editor(contacts, undefined, 'th');
  assert.equal(view.input('c-name'), undefined);
  assert.equal(view.buttons().length, 1);
  view.nodes().find((node) => node.type === 'contact-list').props.onReorder(0, 1);
  view.fill('helper-note', 'Use the front door');
  await view.save();
  assert.equal(view.calls[0].list[0].name, 'Contact 1');
  assert.equal(view.calls[0].list.length, 10);
  assert.equal(view.calls[0].note, 'Use the front door');
});
