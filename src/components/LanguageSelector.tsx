import { Globe } from 'lucide-react';
import { useLang } from '../i18n/LanguageContext';
import { LANG_LABELS } from '../i18n/strings';
import type { Language } from '../../shared/types';

export function LanguageSelector() {
  const { lang, setLang } = useLang();
  return (
    <div className="flex items-center gap-2">
      <Globe className="h-4 w-4 text-white/70" />
      <div className="flex rounded-full bg-white/15 backdrop-blur border border-white/20 p-1">
        {(Object.keys(LANG_LABELS) as Language[]).map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => setLang(l)}
            aria-pressed={lang === l}
            className={`px-3 py-1.5 rounded-full text-sm font-semibold transition-colors ${
              lang === l ? 'bg-white text-emerald-800 shadow' : 'text-white/85 hover:text-white'
            }`}
          >
            {LANG_LABELS[l]}
          </button>
        ))}
      </div>
    </div>
  );
}
