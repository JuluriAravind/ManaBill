import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { Language } from '../../shared/types';
import { t as translate } from './strings';

interface LangCtx {
  lang: Language;
  setLang: (l: Language) => void;
  t: (key: string) => string;
}

const Ctx = createContext<LangCtx>({ lang: 'te', setLang: () => {}, t: (k) => k });

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('manabill-lang') : null;
    return saved === 'hi' || saved === 'en' || saved === 'te' ? saved : 'te';
  });

  const setLang = (l: Language) => {
    setLangState(l);
    window.localStorage.setItem('manabill-lang', l);
  };

  useEffect(() => {
    document.documentElement.lang = lang === 'te' ? 'te' : lang === 'hi' ? 'hi' : 'en';
  }, [lang]);

  return <Ctx.Provider value={{ lang, setLang, t: (k: string) => translate(lang, k) }}>{children}</Ctx.Provider>;
}

export function useLang() {
  return useContext(Ctx);
}
