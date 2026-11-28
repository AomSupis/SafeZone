import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SEED_CHATS, SEED_POSTS, seedStories} from '../lib/demo/seed.ts';

/** In-memory stand-in for the API: shared reports and Story posts, keyed by the stable client ids. */
function fakeApi() {
  const reports = new Map(); const posts = new Map(); const calls = [];
  return {
    calls, reports, posts,
    async getJson(path) {
      calls.push(['GET', path]);
      if (path.endsWith('/companion/reports')) return {reports: [...reports.values()].filter((r) => r.shared)};
      if (path.endsWith('/checkins')) return {posts: [...posts.values()]};
      throw new Error('unexpected GET ' + path);
    },
    async postJson(path, body) {
      calls.push(['POST', path, body]);
      if (path.endsWith('/sessions')) return {id: 's-' + body.client_id};
      if (path.endsWith('/report')) { const id = 'r-' + path.split('/').at(-2); reports.set(id, reports.get(id) ?? {id, shared: false}); return {id}; }
      if (path.endsWith('/share')) { const id = path.split('/').at(-2); reports.get(id).shared = true; reports.get(id).transcript = body.share_transcript; return {}; }
      return {};
    },
    async postForm(path, form) { calls.push(['FORM', path, form]); posts.set(form.client_id, form); return {}; },
  };
}

test('seed creates the shared chats and Story posts once, then nothing on a second run', async () => {
  const api = fakeApi();
  assert.deepEqual(await seedStories(api, 'patient_001'), {chats: SEED_CHATS.length, posts: SEED_POSTS.length});
  assert.equal([...api.reports.values()].filter((r) => r.shared).length, SEED_CHATS.length);
  assert.equal([...api.reports.values()].filter((r) => r.transcript).length, 1, 'one chat shares its transcript, the rest summary only');
  assert.equal(api.posts.size, SEED_POSTS.length);
  const before = api.calls.filter(([m]) => m !== 'GET').length;
  assert.deepEqual(await seedStories(api, 'patient_001'), {chats: 0, posts: 0});
  assert.equal(api.calls.filter(([m]) => m !== 'GET').length, before, 'idempotent: no writes when chats and posts exist');
});

test('seed uses the scripted companion only and stable client ids', async () => {
  const api = fakeApi();
  await seedStories(api, 'patient_001');
  for (const [, path, body] of api.calls.filter(([m, p]) => m === 'POST' && p.endsWith('/sessions'))) {
    assert.equal(body.online_consent, undefined); assert.equal(body.realtime, undefined);
    assert.match(body.client_id, /^seed-chat-/);
  }
  assert.ok(SEED_POSTS.some((p) => p.role === 'patient') && SEED_POSTS.some((p) => p.role === 'caregiver'));
});

test('the demo console seeds chats and Story on first load and on Reset', () => {
  const src = readFileSync(new URL('../components/demo/DemoConsole.tsx', import.meta.url), 'utf8');
  assert.equal((src.match(/await seedChatsAndStory\(\)/g) || []).length, 2);
});
