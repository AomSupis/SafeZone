import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getLanguage, serverLanguage, setLanguage, subscribeLanguage} from '../lib/language-store.ts';
import {localise} from '../lib/caregiver/patient.ts';
import {DICTS} from '../lib/caregiver/i18n.ts';

test('newly mounted views immediately read the selected language and all subscribers switch together', (t) => {
  const previous = globalThis.window;
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  const storage = new Map([['safezone.lang', 'th']]);
  const browser = new EventTarget();
  browser.localStorage = {getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value)};
  globalThis.window = browser;
  assert.equal(getLanguage(), 'th', 'no temporary English state for a newly mounted view');
  const seen = [[], []];
  const off = seen.map(list => subscribeLanguage(() => list.push(getLanguage())));
  setLanguage('en'); setLanguage('th');
  assert.deepEqual(seen, [['en', 'th'], ['en', 'th']]);
  off.forEach(unsubscribe => unsubscribe());
  setLanguage('en');
  assert.deepEqual(seen, [['en', 'th'], ['en', 'th']]);
});

test('switching still synchronizes views when browser storage is blocked', (t) => {
  const previous = globalThis.window;
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  const browser = new EventTarget();
  Object.defineProperty(browser, 'localStorage', {get() { throw new Error('blocked'); }});
  globalThis.window = browser;
  let selected;
  const off = subscribeLanguage(() => { selected = getLanguage(); });
  t.after(off);
  setLanguage('th');
  assert.equal(selected, 'th');
  assert.equal(getLanguage(), 'th');
  assert.equal(serverLanguage(), 'en', 'SSR stays deterministic');
});

test('cross-tab language changes update existing views and unrelated storage events are ignored', (t) => {
  const previous = globalThis.window;
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  const browser = new EventTarget();
  browser.localStorage = {getItem: () => 'th'};
  globalThis.window = browser;
  let calls = 0;
  const off = subscribeLanguage(() => { calls++; });
  t.after(off);
  for (const key of ['other-key', 'safezone.lang']) {
    const event = new Event('storage');
    Object.assign(event, {key, newValue: 'th'});
    browser.dispatchEvent(event);
  }
  assert.equal(calls, 1);
});

test('built-in outing titles, people, places and generated zones translate in both directions', () => {
  for (const english of ['Visit Yai Boon', 'Doctor appointment', 'Saturday merit-making', 'Nam', "Yai Boon’s house".replace('’', "'"), 'Zone 2']) {
    const thai = localise(english, 'th');
    assert.notEqual(thai, english);
    assert.match(thai, /[ก-๙]/);
    assert.equal(localise(thai, 'en'), english);
  }
  assert.equal(localise('My own appointment title', 'th'), 'My own appointment title');
  assert.equal(DICTS.th.metres(150), '150 ม.');
  assert.equal(DICTS.en.metres(150), '150 m');
});
