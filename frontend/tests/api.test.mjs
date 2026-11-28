import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apiFetch, apiFetchForm, apiFetchOptional, ApiError, apiUrl, API_BASE_URL, detailText, errorMessage, paths} from '../lib/api.ts';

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
  assert.equal(paths.checkins('p'), '/patients/p/checkins');
  assert.equal(paths.checkins('p', 42), '/patients/p/checkins?before_id=42');
  assert.equal(paths.checkinComments('p', 7), '/patients/p/checkins/7/comments');
  assert.equal(paths.checkinMedia('p', 'a/b c.jpg'), '/patients/p/checkins/media/a%2Fb%20c.jpg');
  assert.equal(paths.companion('p'), '/patients/p/companion');
  assert.equal(paths.companion('p', '/sessions'), '/patients/p/companion/sessions');
  assert.equal(apiUrl(paths.checkinMedia('p', 'm1')), `${API_BASE_URL}/patients/p/checkins/media/m1`);
});

test('form uploads POST the FormData untouched, without a content type', async (t) => {
  t.after(() => { globalThis.fetch = realFetch; });
  let seen;
  globalThis.fetch = async (url, init) => { seen = {url, init}; return new Response('{"id":3}', {status: 201}); };
  const form = new FormData();
  form.set('text', 'hello');
  assert.deepEqual(await apiFetchForm('/patients/p/checkins', form), {id: 3});
  assert.equal(seen.url, `${API_BASE_URL}/patients/p/checkins`);
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.body, form);
  assert.equal(seen.init.headers, undefined);
});

test('form upload errors are mapped like apiFetch, and aborts pass through', async (t) => {
  t.after(() => { globalThis.fetch = realFetch; });
  const form = new FormData();
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(apiFetchForm('/x', form), (e) => e instanceof ApiError && e.kind === 'network' && e.status === 0);
  globalThis.fetch = reply(413, {detail: 'file_too_large'});
  await assert.rejects(apiFetchForm('/x', form), (e) => e.kind === 'client' && e.status === 413 && e.detail === 'file_too_large');
  globalThis.fetch = reply(502, {});
  await assert.rejects(apiFetchForm('/x', form), (e) => e.kind === 'server' && e.status === 502);
  globalThis.fetch = async (url, init) => { init.signal.throwIfAborted(); return new Response('{}'); };
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(apiFetchForm('/x', form, {signal: abort.signal}), (e) => !(e instanceof ApiError) && e.name === 'AbortError');
});

test('timeoutMs aborts the request and surfaces as a network error', {timeout: 2000}, async (t) => {
  // Mock fetch has no network socket to keep Node running while the abort timer waits.
  const keepAlive = setInterval(() => {}, 1000);
  t.after(() => clearInterval(keepAlive));
  t.after(() => { globalThis.fetch = realFetch; });
  globalThis.fetch = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  await assert.rejects(apiFetch('/health', {timeoutMs: 10}), (e) => e instanceof ApiError && e.kind === 'network');
  // A caller's own signal still works alongside the timeout, and its abort passes through.
  const abort = new AbortController();
  const pending = apiFetch('/health', {signal: abort.signal, timeoutMs: 10_000});
  abort.abort();
  await assert.rejects(pending, (e) => !(e instanceof ApiError) && e.name === 'AbortError');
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
