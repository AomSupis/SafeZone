import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apiFetch, apiFetchOptional, ApiError, API_BASE_URL, detailText, errorMessage, paths} from '../lib/api.ts';

const realFetch = globalThis.fetch;
const reply = (status, body) => async () => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});

test('base URL defaults to the local API without a trailing slash', () => {
  assert.equal(API_BASE_URL, process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, '') || 'http://localhost:8000');
  assert.ok(!API_BASE_URL.endsWith('/'));
});

test('paths encode ids and match the backend routes', () => {
  assert.equal(paths.history('p 1', 5), '/patients/p%201/history?limit=5');
  assert.equal(paths.outingEvents('p', 'o/1'), '/patients/p/outings/o%2F1/events');
  assert.equal(paths.checkin('a b'), '/checkin/a%20b');
});

test('errors are classified as network, client or server', async (t) => {
  t.after(() => { globalThis.fetch = realFetch; });
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(apiFetch('/health'), (e) => e instanceof ApiError && e.kind === 'network' && e.status === 0 && /Cannot reach/.test(e.message));
  globalThis.fetch = reply(422, {detail: [{msg: 'bad latitude'}]});
  await assert.rejects(apiFetch('/locations', {method: 'POST', body: {}}), (e) => e.kind === 'client' && e.status === 422 && e.message.includes('bad latitude'));
  globalThis.fetch = reply(500, {detail: 'boom'});
  await assert.rejects(apiFetch('/health'), (e) => e.kind === 'server' && e.status === 500 && !e.message.includes('boom'));
});

test('optional calls turn 404 into null but still throw other errors', async (t) => {
  t.after(() => { globalThis.fetch = realFetch; });
  globalThis.fetch = reply(404, {detail: 'Contacts are only served when the API runs with SAFEZONE_DEMO=1.'});
  assert.equal(await apiFetchOptional('/patients/p/contacts'), null);
  globalThis.fetch = reply(503, {});
  await assert.rejects(apiFetchOptional('/patients/p/contacts'), (e) => e.status === 503);
});

test('JSON bodies are sent with a content type, and successes return JSON', async (t) => {
  t.after(() => { globalThis.fetch = realFetch; });
  let seen;
  globalThis.fetch = async (url, init) => { seen = {url, init}; return new Response('{"id":1,"status":"stored"}', {status: 201}); };
  assert.deepEqual(await apiFetch('/locations', {method: 'POST', body: {a: 1}}), {id: 1, status: 'stored'});
  assert.equal(seen.url, `${API_BASE_URL}/locations`);
  assert.equal(seen.init.headers['Content-Type'], 'application/json');
  assert.equal(seen.init.body, '{"a":1}');
});

test('helpers', () => {
  assert.equal(detailText({detail: 'x'}), 'x');
  assert.equal(detailText('nope'), '');
  assert.equal(errorMessage(42, 'fallback'), 'fallback');
});
