export type Language = 'en' | 'th';
const KEY = 'safezone.lang';
const EVENT = 'safezone-language';
let memory: Language = 'en';
const valid = (value: unknown): value is Language => value === 'en' || value === 'th';

export function getLanguage(): Language {
  if (typeof window === 'undefined') return 'en';
  try { const saved = window.localStorage.getItem(KEY); if (valid(saved)) return saved; } catch { /* Use memory when storage is blocked. */ }
  return memory;
}

export const serverLanguage = (): Language => 'en';

export function subscribeLanguage(notify: () => void): () => void {
  const target = window;
  const update = (event: Event) => {
    if (event.type === 'storage' && (event as StorageEvent).key !== KEY) return;
    const value = event.type === EVENT ? (event as CustomEvent).detail : (event as StorageEvent).newValue;
    if (valid(value)) memory = value;
    notify();
  };
  target.addEventListener('storage', update);
  target.addEventListener(EVENT, update);
  return () => { target.removeEventListener('storage', update); target.removeEventListener(EVENT, update); };
}

export function setLanguage(value: Language) {
  memory = value;
  try { window.localStorage.setItem(KEY, value); } catch { /* All mounted views still use the same memory value. */ }
  window.dispatchEvent(new CustomEvent(EVENT, {detail: value}));
}
