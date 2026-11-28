'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { API, PATIENT_ID } from '../../lib/caregiver/config';
import { readDemoSession, type DemoSession } from '../../lib/demo-session';
import { useEntryLanguage } from '../../lib/entry-i18n';
import LanguageSwitch from '../entry/LanguageSwitch';
import BrandLogo from '../brand/BrandLogo';

type Comment = { id: number; author_name: string; author_role: 'patient' | 'caregiver'; text: string; created_at: string };
type Media = { id: string; mime: string; size: number };
type Post = Comment & { media: Media[]; comments: Comment[] };
const MAX_BYTES = 25 * 1024 * 1024;
const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime';
const TEXT = {
  en: {
    title: 'Check-in', back: 'Back', eyebrow: 'LITTLE MOMENTS, SHARED', intro: 'A photo, a few words, a moment together.',
    shared: 'Shared with your care circle', patient: 'Receiving care', caregiver: 'Caregiver',
    compose: 'Share a moment', placeholder: 'How is your day going?', add: 'Add photos or video',
    limits: 'Up to 4 files · 25 MB each · JPG, PNG, WebP, GIF, MP4, WebM or MOV',
    remove: 'Remove attachment', publish: 'Post check-in', posting: 'Posting…', cancel: 'Cancel upload',
    emptyTitle: 'Your first shared moment', empty: 'Say hello, share a photo or post a short video. Both you and your caregiver can join in.',
    loading: 'Loading check-ins…', refreshError: 'Could not refresh check-ins. Please check your connection.', retry: 'Try again',
    uploadError: 'Could not post. Your draft is still here. Please try again.', commentError: 'Could not send the comment. Please try again.',
    sizeError: 'Each file must be 25 MB or smaller.', typeError: 'Please choose a supported photo or video format.', countError: 'You can add up to 4 files per check-in.',
    emptyError: 'Write something or add a photo or video first.', emptyFile: 'This file is empty. Please choose another.',
    comments: 'Comments', commentLabel: 'Write a comment', commentHint: 'Leave a little reply…', send: 'Send', sending: 'Sending…',
    more: 'Load earlier check-ins', moreLoading: 'Loading…', saved: 'Check-in posted.', commentSaved: 'Comment added.',
    note: 'Demo · Posts and media are saved on this computer. Both roles use the same demo care circle.', media: 'Check-in attachment',
  },
  th: {
    title: 'เช็กอิน', back: 'กลับ', eyebrow: 'แบ่งปันช่วงเวลาเล็ก ๆ ของเรา', intro: 'หนึ่งภาพ ข้อความสั้น ๆ และช่วงเวลาที่ได้ใกล้กัน',
    shared: 'แบ่งปันกับคนที่ดูแลคุณ', patient: 'ผู้รับการดูแล', caregiver: 'ผู้ดูแล',
    compose: 'แบ่งปันช่วงเวลาของคุณ', placeholder: 'วันนี้เป็นอย่างไรบ้าง?', add: 'เพิ่มรูปภาพหรือวิดีโอ',
    limits: 'สูงสุด 4 ไฟล์ · ไฟล์ละไม่เกิน 25 MB · JPG, PNG, WebP, GIF, MP4, WebM หรือ MOV',
    remove: 'นำไฟล์แนบออก', publish: 'โพสต์เช็กอิน', posting: 'กำลังโพสต์…', cancel: 'ยกเลิกการอัปโหลด',
    emptyTitle: 'เริ่มแบ่งปันช่วงเวลาแรก', empty: 'ทักทาย แบ่งปันรูปภาพ หรือโพสต์วิดีโอสั้น ๆ ทั้งคุณและผู้ดูแลร่วมพูดคุยกันได้',
    loading: 'กำลังโหลดเช็กอิน…', refreshError: 'โหลดเช็กอินไม่ได้ กรุณาตรวจสอบการเชื่อมต่อ', retry: 'ลองอีกครั้ง',
    uploadError: 'โพสต์ไม่สำเร็จ ข้อความร่างของคุณยังอยู่ กรุณาลองอีกครั้ง', commentError: 'ส่งความคิดเห็นไม่สำเร็จ กรุณาลองอีกครั้ง',
    sizeError: 'แต่ละไฟล์ต้องมีขนาดไม่เกิน 25 MB', typeError: 'กรุณาเลือกรูปภาพหรือวิดีโอในรูปแบบที่รองรับ', countError: 'แนบไฟล์ได้สูงสุด 4 ไฟล์ต่อเช็กอิน',
    emptyError: 'กรุณาเขียนข้อความหรือเพิ่มรูปภาพหรือวิดีโอก่อน', emptyFile: 'ไฟล์นี้ว่างเปล่า กรุณาเลือกไฟล์อื่น',
    comments: 'ความคิดเห็น', commentLabel: 'เขียนความคิดเห็น', commentHint: 'ส่งข้อความสั้น ๆ ถึงกัน…', send: 'ส่ง', sending: 'กำลังส่ง…',
    more: 'โหลดเช็กอินก่อนหน้า', moreLoading: 'กำลังโหลด…', saved: 'โพสต์เช็กอินแล้ว', commentSaved: 'เพิ่มความคิดเห็นแล้ว',
    note: 'โหมดสาธิต · โพสต์และไฟล์สื่อบันทึกในคอมพิวเตอร์เครื่องนี้ ทั้งสองบทบาทใช้กลุ่มผู้ดูแลจำลองเดียวกัน', media: 'ไฟล์แนบเช็กอิน',
  },
};
type Words = typeof TEXT.en;
type ErrorKey = 'uploadError' | 'commentError' | 'sizeError' | 'typeError' | 'countError' | 'emptyError' | 'emptyFile';
const base = `${API}/patients/${PATIENT_ID}/checkins`;
const mediaUrl = (id: string) => `${base}/media/${encodeURIComponent(id)}`;
const merge = (older: Post[], fresh: Post[]) => [...new Map([...older, ...fresh].map(p => [p.id, p])).values()].sort((a, b) => b.id - a.id);

async function responseError(response: Response, fallback: ErrorKey): Promise<ErrorKey> {
  const errors: Record<string, ErrorKey> = { file_too_large: 'sizeError', unsupported_media: 'typeError', too_many_files: 'countError', empty_post: 'emptyError', empty_file: 'emptyFile' };
  try { const body = await response.json(); return errors[body.detail] || fallback; } catch { return fallback; }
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
      const response = await fetch(`${base}/${postId}/comments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: text.trim(), author_name: author.name, author_role: author.role, client_id: requestId.current }) });
      if (!response.ok) throw new Error();
      onAdded(await response.json()); setText(''); requestId.current = null;
    } catch { setError(true); } finally { inFlight.current = false; setBusy(false); }
  }
  return <form className="ci-comment-form" onSubmit={submit}>
    <label className="ci-sr" htmlFor={`comment-${postId}`}>{t.commentLabel}</label>
    <div className="ci-comment-input"><textarea id={`comment-${postId}`} rows={2} maxLength={2000} placeholder={t.commentHint} value={text} disabled={busy} onChange={e => { setText(e.target.value); requestId.current = null; setError(false); }}/><button className="ci-send" disabled={busy || !text.trim()}>{busy ? t.sending : t.send}</button></div>
    {error && <p className="ci-error" role="alert">{t.commentError}</p>}
  </form>;
}

export default function CheckInFeed({ author: provided, onBack }: { author?: DemoSession; onBack: () => void }) {
  const { lang, setLang } = useEntryLanguage();
  const t = TEXT[lang];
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
      const response = await fetch(base, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error();
      const data = await response.json() as { posts: Post[]; has_more: boolean };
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
    if (next.length > 4) setError('countError');
    else if (next.some(f => f.size > MAX_BYTES)) setError('sizeError');
    else if (next.some(f => f.size === 0)) setError('emptyFile');
    else if (next.some(f => !ACCEPT.split(',').includes(f.type))) setError('typeError');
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
      const response = await fetch(base, { method: 'POST', body, signal: abort.signal });
      if (!response.ok) { setError(await responseError(response, 'uploadError')); return; }
      const post = await response.json() as Post;
      if (!mounted.current) return;
      setPosts(old => merge(old, [post])); setText(''); setFiles([]); requestId.current = null; setStatus('saved');
    } catch { if (mounted.current) setError('uploadError'); }
    finally { controller.current = null; if (mounted.current) setBusy(false); }
  }

  async function loadOlder() {
    if (olderBusy || !posts.length) return;
    setOlderBusy(true);
    try {
      const response = await fetch(`${base}?before_id=${posts[posts.length - 1].id}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error();
      const data = await response.json() as { posts: Post[]; has_more: boolean };
      olderLoaded.current = true; setPosts(old => merge(old, data.posts)); setHasMore(data.has_more); setLoadError(false);
    } catch { setLoadError(true); } finally { setOlderBusy(false); }
  }
  function date(value: string) { return new Date(value).toLocaleString(lang === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }); }

  return <div className="ci-feed" lang={lang}>
    <div className="ci-top"><button type="button" className="ci-back" onClick={onBack}>← {t.back}</button><BrandLogo size="small"/><LanguageSwitch lang={lang} onChange={setLang}/></div>
    <p className="ci-eyebrow">{t.eyebrow}</p><h1>{t.title}</h1><p className="ci-intro">{t.intro}</p>
    <p className="ci-audience"><span aria-hidden="true">♡</span> {t.shared}</p>
    <form className="ci-compose" onSubmit={publish}>
      <div className="ci-author"><span className="ci-avatar" aria-hidden="true">{author.name.slice(0, 1)}</span><div><strong>{author.name}</strong><small>{t[author.role]}</small></div></div>
      <label className="ci-sr" htmlFor="checkin-text">{t.compose}</label>
      <textarea id="checkin-text" maxLength={4000} rows={3} placeholder={t.placeholder} value={text} disabled={busy} onChange={e => { setText(e.target.value); requestId.current = null; setError(null); setStatus(null); }}/>
      {files.length > 0 && <div className="ci-previews">{files.map((file, i) => <div className="ci-preview" key={`${file.name}-${i}`}>
        {previews[i] && (file.type.startsWith('image/') ? <img src={previews[i]} alt={file.name}/> : <video src={previews[i]} controls preload="metadata"/>)}
        <span title={file.name}>{file.name}</span><button type="button" aria-label={`${t.remove}: ${file.name}`} disabled={busy} onClick={() => { setFiles(old => old.filter((_, index) => index !== i)); requestId.current = null; setError(null); }}>×</button>
      </div>)}</div>}
      <input ref={input} id="checkin-files" className="ci-file-input" type="file" accept={ACCEPT} multiple disabled={busy} onChange={e => choose(e.target.files)} aria-describedby="checkin-limits" aria-label={t.add}/>
      <div className="ci-compose-actions"><button type="button" className="ci-attach" disabled={busy || files.length === 4} onClick={() => input.current?.click()}><span aria-hidden="true">＋</span> {t.add}</button><button className="ci-primary" type="submit" disabled={busy || (!text.trim() && !files.length)}>{busy ? t.posting : t.publish}</button></div>
      <p id="checkin-limits" className="ci-limits">{t.limits}</p>
      {busy && <button type="button" className="ci-back" onClick={() => controller.current?.abort()}>{t.cancel}</button>}
      {error && <p className="ci-error" role="alert">{t[error]}</p>}
    </form>
    <div role="status" className="ci-status">{status ? t[status] : ''}</div>
    {loadError && <div className="ci-error" role="alert">{t.refreshError} <button onClick={() => void refresh()}>{t.retry}</button></div>}
    {!loaded && <p role="status">{t.loading}</p>}
    {loaded && !loadError && !posts.length && <div className="ci-empty"><span aria-hidden="true">♡</span><h2>{t.emptyTitle}</h2><p>{t.empty}</p></div>}
    <div className="ci-posts">{posts.map(post => <article className="ci-post" key={post.id}>
      <div className="ci-author"><span className={`ci-avatar ${post.author_role}`} aria-hidden="true">{post.author_name.slice(0, 1)}</span><div><strong>{post.author_name}</strong><small>{t[post.author_role]} · <time dateTime={post.created_at}>{date(post.created_at)}</time></small></div></div>
      {post.text && <p className="ci-post-text">{post.text}</p>}
      {post.media.length > 0 && <div className="ci-media">{post.media.map((media, i) => media.mime.startsWith('image/') ? <a key={media.id} href={mediaUrl(media.id)} target="_blank" rel="noopener noreferrer"><img loading="lazy" src={mediaUrl(media.id)} alt={`${t.media} ${i + 1}`}/></a> : <video key={media.id} controls preload="metadata" playsInline src={mediaUrl(media.id)} aria-label={`${t.media} ${i + 1}`}/>)}</div>}
      <div className="ci-comments"><h2>{t.comments} <span>{post.comments.length}</span></h2>
        {post.comments.map(comment => <div className="ci-comment" key={comment.id}><strong>{comment.author_name} <span>{t[comment.author_role]}</span></strong><p>{comment.text}</p><time dateTime={comment.created_at}>{date(comment.created_at)}</time></div>)}
        <CommentForm postId={post.id} author={author} words={t} onAdded={comment => { setPosts(old => old.map(p => p.id === post.id ? { ...p, comments: [...p.comments.filter(c => c.id !== comment.id), comment].sort((a, b) => a.id - b.id) } : p)); setStatus('commentSaved'); }}/>
      </div>
    </article>)}</div>
    {hasMore && <button className="ci-more" disabled={olderBusy} onClick={() => void loadOlder()}>{olderBusy ? t.moreLoading : t.more}</button>}
    <p className="ci-note">{t.note}</p>
  </div>;
}
