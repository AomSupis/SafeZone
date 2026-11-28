'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { PATIENT_ID, PATIENT_TZ } from '../../lib/caregiver/config';
import { clockNow } from '../../lib/caregiver/clock';
import { localise } from '../../lib/caregiver/patient';
import { apiFetch, apiFetchForm, apiUrl, ApiError, paths } from '../../lib/api';
import { readDemoSession, type DemoSession } from '../../lib/demo-session';
import { useEntryLanguage } from '../../lib/entry-i18n';
import {
  ACCEPT, MAX_FILES, STORY_WORDS, authorLine, fileProblem, groupByDay, jumpTarget, localDay, replyLabel, storyDayLabel, storyTime,
  type FileProblem, type StoryComment as Comment, type StoryPost as Post, type StoryWords as Words,
} from '../../lib/story';
import BrandLogo from '../brand/BrandLogo';

type ErrorKey = FileProblem | 'uploadError' | 'commentError' | 'emptyError';
type Page = { posts: Post[]; has_more: boolean };
const mediaUrl = (id: string) => apiUrl(paths.checkinMedia(PATIENT_ID, id));
const merge = (older: Post[], fresh: Post[]) => [...new Map([...older, ...fresh].map(p => [p.id, p])).values()].sort((a, b) => b.id - a.id);
const dayId = (date: string) => `story-day-${date}`;

/** Maps the backend's detail code (ApiError.detail) to a UI message key. Network failures use the fallback. */
function uploadError(e: unknown, fallback: ErrorKey): ErrorKey {
  const errors: Record<string, ErrorKey> = { file_too_large: 'sizeError', unsupported_media: 'typeError', too_many_files: 'countError', empty_post: 'emptyError', empty_file: 'emptyFile' };
  return (e instanceof ApiError && e.kind !== 'network' && errors[e.detail]) || fallback;
}

function CommentForm({ postId, author, words: t, onAdded }: { postId: number; author: DemoSession; words: Words; onAdded: (comment: Comment) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const requestId = useRef<string | null>(null);
  const inFlight = useRef(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(false);
    requestId.current ||= crypto.randomUUID();
    try {
      onAdded(await apiFetch<Comment>(paths.checkinComments(PATIENT_ID, postId), { method: 'POST', body: { text: text.trim(), author_name: author.name, author_role: author.role, client_id: requestId.current } }));
      setText(''); requestId.current = null;
    } catch { setError(true); } finally { inFlight.current = false; setBusy(false); }
  }
  return <form className="ci-comment-form" onSubmit={submit}>
    <label className="ci-sr" htmlFor={`comment-${postId}`}>{t.commentLabel}</label>
    <div className="ci-comment-input"><textarea id={`comment-${postId}`} rows={2} maxLength={2000} placeholder={t.commentHint} value={text} disabled={busy} onChange={e => { setText(e.target.value); requestId.current = null; setError(false); }}/><button className="ci-send" disabled={busy || !text.trim()}>{busy ? t.sending : t.send}</button></div>
    {error && <p className="ci-error" role="alert">{t.commentError}</p>}
  </form>;
}

/** Story: the care circle's shared journal. Both roles read the same feed and both can share a moment. */
export default function CheckInFeed({ author: provided, onBack }: { author?: DemoSession; /** Absent when the feed is a tab: the tab bar is the way out. */ onBack?: () => void }) {
  const { lang } = useEntryLanguage();
  const t = STORY_WORDS[lang];
  const [author, setAuthor] = useState<DemoSession>(provided || { role: 'caregiver', name: 'Nok' });
  const [posts, setPosts] = useState<Post[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [olderBusy, setOlderBusy] = useState(false);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);
  const [status, setStatus] = useState<'saved' | 'commentSaved' | null>(null);
  const [openReplies, setOpenReplies] = useState<ReadonlySet<number>>(() => new Set());
  const [wanted, setWanted] = useState<string | null>(null);
  const [jumpNote, setJumpNote] = useState<'nearest' | 'none' | null>(null);
  const olderLoaded = useRef(false);
  const pollBusy = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const requestId = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);

  useEffect(() => { if (!provided) { const saved = readDemoSession(); if (saved?.role === 'caregiver') setAuthor(saved); } }, [provided]);
  useEffect(() => { const urls = files.map(f => URL.createObjectURL(f)); setPreviews(urls); return () => urls.forEach(url => URL.revokeObjectURL(url)); }, [files]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; controller.current?.abort(); }; }, []);

  const refresh = useCallback(async () => {
    if (pollBusy.current) return;
    pollBusy.current = true;
    try {
      const data = await apiFetch<Page>(paths.checkins(PATIENT_ID), { timeoutMs: 15000 });
      if (!mounted.current) return;
      setPosts(old => merge(old, data.posts)); setLoadError(false);
      if (!olderLoaded.current) setHasMore(data.has_more);
    } catch { if (mounted.current) setLoadError(true); }
    finally { pollBusy.current = false; if (mounted.current) setLoaded(true); }
  }, []);
  useEffect(() => { void refresh(); const timer = setInterval(() => void refresh(), 5000); return () => clearInterval(timer); }, [refresh]);

  function choose(selected: FileList | null) {
    if (!selected) return;
    const next = [...files, ...Array.from(selected)];
    const problem = fileProblem(next);
    if (problem) setError(problem);
    else { setFiles(next); setError(null); requestId.current = null; setStatus(null); }
    if (input.current) input.current.value = '';
  }

  async function publish(event: FormEvent) {
    event.preventDefault();
    if (controller.current || busy) return;
    if (!text.trim() && !files.length) { setError('emptyError'); return; }
    setBusy(true); setError(null); setStatus(null);
    requestId.current ||= crypto.randomUUID();
    const abort = new AbortController(); controller.current = abort;
    const body = new FormData();
    body.set('author_name', author.name); body.set('author_role', author.role); body.set('text', text.trim()); body.set('client_id', requestId.current);
    files.forEach(file => body.append('files', file));
    try {
      const post = await apiFetchForm<Post>(paths.checkins(PATIENT_ID), body, { signal: abort.signal });
      if (!mounted.current) return;
      setPosts(old => merge(old, [post])); setText(''); setFiles([]); requestId.current = null; setStatus('saved');
    } catch (e) { if (mounted.current) setError(uploadError(e, 'uploadError')); }
    finally { controller.current = null; if (mounted.current) setBusy(false); }
  }

  const loadOlder = useCallback(async (before: number) => {
    setOlderBusy(true);
    try {
      const data = await apiFetch<Page>(paths.checkins(PATIENT_ID, before), { timeoutMs: 15000 });
      if (!mounted.current) return;
      olderLoaded.current = true; setPosts(old => merge(old, data.posts)); setHasMore(data.has_more); setLoadError(false);
    } catch { if (mounted.current) { setLoadError(true); setWanted(null); } } finally { if (mounted.current) setOlderBusy(false); }
  }, []);

  const today = localDay(clockNow(), PATIENT_TZ);
  const days = useMemo(() => groupByDay(posts, PATIENT_TZ), [posts]);
  const dates = useMemo(() => days.map(d => d.date), [days]);
  const oldestId = posts.length ? posts[posts.length - 1].id : null;

  // Go to a day: load older pages until that day (or the closest earlier one) is on screen, then move focus to it.
  useEffect(() => {
    if (!wanted || olderBusy) return;
    const jump = jumpTarget(dates, wanted, hasMore);
    if (jump.kind === 'load' && oldestId !== null) { void loadOlder(oldestId); return; }
    setWanted(null);
    if (jump.kind === 'load' || jump.kind === 'none') { setJumpNote('none'); return; }
    setJumpNote(jump.kind === 'nearest' ? 'nearest' : null);
    const heading = document.getElementById(dayId(jump.date));
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    heading?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
    heading?.focus({ preventScroll: true });
  }, [wanted, olderBusy, hasMore, dates, oldestId, loadOlder]);

  /** A reply written on a later day says which day, so a bare time is never read as the post's day. */
  const replyDay = (iso: string, postDay: string) => { const d = localDay(iso, PATIENT_TZ); return d === postDay ? '' : `${storyDayLabel(d, today, lang)} · `; };
  function lookBack(date: string) { if (/^\d{4}-\d{2}-\d{2}$/.test(date)) { setJumpNote(null); setWanted(date); } }
  function toggleReplies(id: number) { setOpenReplies(old => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; }); }

  return <div className="ci-feed st-feed" lang={lang}>
    <div className="ci-top">{onBack && <button type="button" className="ci-back" onClick={onBack}>← {t.back}</button>}<BrandLogo size="small"/></div>
    <p className="ci-eyebrow">{t.eyebrow}</p><h1>{t.title}</h1><p className="ci-intro">{t.intro}</p>
    <p className="ci-audience"><span aria-hidden="true">♡</span> {t.shared}</p>
    <form className="ci-compose st-compose" onSubmit={publish}>
      <div className="ci-author"><span className="ci-avatar" aria-hidden="true">{author.name.slice(0, 1)}</span><div><strong>{localise(author.name, lang)}</strong><small>{author.role === 'caregiver' ? t.caregiverRole : t.patient}</small></div></div>
      <label className="ci-sr" htmlFor="checkin-text">{t.compose}</label>
      <textarea id="checkin-text" maxLength={4000} rows={3} placeholder={t.placeholder} value={text} disabled={busy} onChange={e => { setText(e.target.value); requestId.current = null; setError(null); setStatus(null); }}/>
      {files.length > 0 && <div className="ci-previews">{files.map((file, i) => <div className="ci-preview" key={`${file.name}-${i}`}>
        {previews[i] && (file.type.startsWith('image/') ? <img src={previews[i]} alt={file.name}/> : <video src={previews[i]} controls preload="metadata"/>)}
        <span title={file.name}>{file.name}</span><button type="button" aria-label={`${t.remove}: ${file.name}`} disabled={busy} onClick={() => { setFiles(old => old.filter((_, index) => index !== i)); requestId.current = null; setError(null); }}>×</button>
      </div>)}</div>}
      <input ref={input} id="checkin-files" className="ci-file-input" type="file" accept={ACCEPT} multiple disabled={busy} onChange={e => choose(e.target.files)} aria-describedby="checkin-limits" aria-label={t.add}/>
      <div className="ci-compose-actions"><button type="button" className="ci-attach" disabled={busy || files.length === MAX_FILES} onClick={() => input.current?.click()}><span aria-hidden="true">＋</span> {t.add}</button><button className="ci-primary" type="submit" disabled={busy || (!text.trim() && !files.length)}>{busy ? t.posting : t.publish}</button></div>
      <p id="checkin-limits" className="ci-limits">{t.limits}</p>
      {busy && <button type="button" className="ci-back" onClick={() => controller.current?.abort()}>{t.cancel}</button>}
      {error && <p className="ci-error" role="alert">{t[error]}</p>}
    </form>
    <div role="status" className="ci-status">{status ? t[status] : ''}</div>
    {loadError && <div className="ci-error" role="alert">{t.refreshError} <button onClick={() => void refresh()}>{t.retry}</button></div>}
    {!loaded && <p role="status" className="st-loading">{t.loading}</p>}
    {loaded && !loadError && !posts.length && <div className="ci-empty"><span aria-hidden="true">♡</span><h2>{t.emptyTitle}</h2><p>{t.empty}</p></div>}
    {posts.length > 0 && <section className="st-lookback" aria-label={t.lookBack}>
      <h2 className="st-lookback-title">{t.lookBack}</h2>
      <div className="st-days">{dates.map(date => <button type="button" key={date} className="st-day-chip" onClick={() => lookBack(date)}>{storyDayLabel(date, today, lang)}</button>)}</div>
      <label className="st-pick"><span>{t.pickDay}</span><input type="date" max={today} onChange={e => lookBack(e.target.value)}/></label>
      <p role="status" className="st-jump-note">{wanted ? t.looking : jumpNote ? t[jumpNote] : ''}</p>
    </section>}
    <div className="st-days-list">{days.map(day => <section className="st-day" key={day.date} aria-labelledby={dayId(day.date)}>
      <h2 className="st-day-head" id={dayId(day.date)} tabIndex={-1}>{storyDayLabel(day.date, today, lang)}</h2>
      {day.posts.map(post => {
        const open = openReplies.has(post.id);
        const textOnly = !post.media.length;
        return <article className={`st-post${textOnly ? ' st-post-words' : ''}`} key={post.id}>
          <p className="st-by"><span className={`st-dot ${post.author_role}`} aria-hidden="true"/>{authorLine({ ...post, author_name: localise(post.author_name, lang) }, lang)} · <time dateTime={post.created_at}>{storyTime(post.created_at, lang, PATIENT_TZ)}</time></p>
          {post.media.length > 0 && <div className="st-media">{post.media.map((media, i) => {
            const label = `${media.mime.startsWith('image/') ? t.photo : t.video}${post.media.length > 1 ? ` ${i + 1}` : ''}`;
            return media.mime.startsWith('image/')
              ? <a key={media.id} href={mediaUrl(media.id)} target="_blank" rel="noopener noreferrer"><img loading="lazy" src={mediaUrl(media.id)} alt={label}/></a>
              : <video key={media.id} controls preload="metadata" playsInline src={mediaUrl(media.id)} aria-label={label}/>;
          })}</div>}
          {post.text && <p className="st-caption">{post.text}</p>}
          <div className="st-replies">
            <button type="button" className="st-reply-toggle" aria-expanded={open} aria-controls={`replies-${post.id}`} onClick={() => toggleReplies(post.id)}>{replyLabel(post.comments.length, open, lang)}</button>
            {open && <div id={`replies-${post.id}`}>
              {post.comments.map(comment => <div className="st-reply" key={comment.id}><p className="st-by">{authorLine({ ...comment, author_name: localise(comment.author_name, lang) }, lang)} · <time dateTime={comment.created_at}>{replyDay(comment.created_at, day.date)}{storyTime(comment.created_at, lang, PATIENT_TZ)}</time></p><p>{comment.text}</p></div>)}
              <CommentForm postId={post.id} author={author} words={t} onAdded={comment => { setPosts(old => old.map(p => p.id === post.id ? { ...p, comments: [...p.comments.filter(c => c.id !== comment.id), comment].sort((a, b) => a.id - b.id) } : p)); setStatus('commentSaved'); }}/>
            </div>}
          </div>
        </article>;
      })}
    </section>)}</div>
    {hasMore && <button className="ci-more" disabled={olderBusy} onClick={() => { if (oldestId !== null) void loadOlder(oldestId); }}>{olderBusy ? t.moreLoading : t.more}</button>}
    <p className="ci-note">{t.note}</p>
  </div>;
}
