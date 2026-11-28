// Demo seed for the Timeline Chats filter and the Story feed: a few conversations Sai has already chosen to share and
// two Story posts, created through the same public API the app uses (scripted companion, no OpenAI, no LINE).
// No React and no runtime imports, so the node tests can load this file directly.

export type SeedChat = { key: string; text: string; shareTranscript: boolean };
export type SeedPost = { key: string; author: string; role: 'patient' | 'caregiver'; text: string };

/** Benign everyday words only: none of these may match a companion help phrase (pytest checks this). */
export const SEED_CHATS: SeedChat[] = [
  { key: 'seed-chat-sleep', text: 'I slept well last night and had rice soup for breakfast.', shareTranscript: false },
  { key: 'seed-chat-walk', text: 'Nam and I walked to the market this morning. The mangoes looked lovely.', shareTranscript: true },
  { key: 'seed-chat-tired', text: 'I feel a bit tired this afternoon, so I will have a nap after lunch.', shareTranscript: false },
];

export const SEED_POSTS: SeedPost[] = [
  { key: 'seed-post-orchids', author: 'Sai', role: 'patient', text: 'เช้านี้รดน้ำต้นกล้วยไม้แล้วค่ะ ดอกเริ่มบานแล้ว' },
  { key: 'seed-post-temple', author: 'Nok', role: 'caregiver', text: 'Mum enjoyed the temple fair with Nam today. She bought jasmine garlands for the house.' },
];

export type SeedApi = {
  getJson<T>(path: string): Promise<T>;
  postJson<T>(path: string, body: unknown): Promise<T>;
  postForm<T>(path: string, form: Record<string, string>): Promise<T>;
};

export type SeedResult = { chats: number; posts: number };

/**
 * Seeds only what is missing: chats when the patient has no shared reports yet, posts when the Story feed is empty.
 * Stable client ids make every call idempotent on the server too, so a retry or a second Reset never duplicates.
 */
export async function seedStories(api: SeedApi, patientId: string, name = 'Sai'): Promise<SeedResult> {
  const result: SeedResult = { chats: 0, posts: 0 };
  const base = `/patients/${encodeURIComponent(patientId)}/companion`;
  const shared = await api.getJson<{ reports: unknown[] }>(`${base}/reports`);
  if (shared.reports.length === 0) {
    for (const chat of SEED_CHATS) {
      const session = await api.postJson<{ id: string }>(`${base}/sessions`, { name, language: 'en', client_id: chat.key });
      await api.postJson(`${base}/sessions/${session.id}/messages`, { text: chat.text, client_id: `${chat.key}-m1`, language: 'en' });
      const report = await api.postJson<{ id: string }>(`${base}/sessions/${session.id}/report`, {});
      await api.postJson(`${base}/reports/${report.id}/share`, { confirm: true, share_transcript: chat.shareTranscript });
      result.chats += 1;
    }
  }
  const posts = await api.getJson<{ posts: unknown[] }>(`/patients/${encodeURIComponent(patientId)}/checkins`);
  if (posts.posts.length === 0) {
    for (const post of SEED_POSTS) {
      await api.postForm(`/patients/${encodeURIComponent(patientId)}/checkins`, { author_name: post.author, author_role: post.role, client_id: post.key, text: post.text });
      result.posts += 1;
    }
  }
  return result;
}
