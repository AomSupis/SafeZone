'use client';
import type { Lang } from '../../lib/caregiver/i18n';
export default function LanguageSwitch({ lang, onChange }: { lang: Lang; onChange: (lang: Lang) => void }) {
  return <div className="sz-language" role="group" aria-label="Language / ภาษา">
    <button lang="en" aria-pressed={lang === 'en'} onClick={() => onChange('en')}>EN</button>
    <button lang="th" aria-pressed={lang === 'th'} onClick={() => onChange('th')}>ไทย</button>
  </div>;
}
