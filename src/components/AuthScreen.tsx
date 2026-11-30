import { useState, type FormEvent } from 'react';
import { Mic, LogIn, UserPlus, Zap } from 'lucide-react';
import { useLang } from '../i18n/LanguageContext';
import { LanguageSelector } from './LanguageSelector';
import { api } from '../lib/api';
import type { User } from '../../shared/types';

export function AuthScreen({ onAuthed }: { onAuthed: (u: User) => void }) {
  const { t } = useLang();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [shopName, setShopName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const user = mode === 'login'
        ? await api.login(phone, password)
        : await api.register(phone, password, shopName);
      onAuthed(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('networkError'));
    } finally {
      setBusy(false);
    }
  };

  const demo = async () => {
    setError(null);
    setBusy(true);
    try {
      onAuthed(await api.demo());
    } catch {
      setError(t('networkError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-900 via-emerald-800 to-emerald-950 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="flex justify-center mb-6">
          <LanguageSelector />
        </div>
        <div className="text-center mb-8">
          <div className="mx-auto mb-4 h-20 w-20 rounded-3xl bg-white/10 backdrop-blur flex items-center justify-center border border-white/20">
            <Mic className="h-10 w-10 text-white" />
          </div>
          <h1 className="text-4xl font-bold text-white tracking-tight">{t('appName')}</h1>
          <p className="mt-2 text-emerald-100 text-lg">{t('tagline')}</p>
        </div>

        <div className="bg-white rounded-3xl shadow-2xl p-6">
          <div className="grid grid-cols-2 gap-2 p-1 bg-gray-100 rounded-xl mb-5">
            {(['login', 'register'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`py-2.5 rounded-lg font-semibold text-sm transition-colors ${
                  mode === m ? 'bg-white shadow text-emerald-700' : 'text-gray-500'
                }`}
              >
                {m === 'login' ? t('signIn') : t('signUp')}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="space-y-4">
            {mode === 'register' && (
              <label className="block">
                <span className="text-sm font-medium text-gray-700">{t('shopName')}</span>
                <input
                  type="text"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-gray-300 px-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  placeholder={t('shopName')}
                />
              </label>
            )}
            <label className="block">
              <span className="text-sm font-medium text-gray-700">{t('phone')}</span>
              <input
                type="tel"
                inputMode="numeric"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                className="mt-1 w-full rounded-xl border border-gray-300 px-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-emerald-500"
                placeholder="9876543210"
              />
            </label>
            <label className="block">
              <span className="text-sm font-medium text-gray-700">{t('password')}</span>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-xl border border-gray-300 px-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </label>

            {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}

            <button
              type="submit"
              disabled={busy}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3.5 text-white font-semibold text-lg hover:bg-emerald-700 active:scale-[.99] transition disabled:opacity-60"
            >
              {mode === 'login' ? <LogIn className="h-5 w-5" /> : <UserPlus className="h-5 w-5" />}
              {mode === 'login' ? t('signIn') : t('signUp')}
            </button>
          </form>

          <div className="mt-5 border-t border-gray-200 pt-5">
            <button
              type="button"
              onClick={demo}
              disabled={busy}
              className="w-full flex items-center justify-center gap-2 rounded-xl border-2 border-emerald-600 px-4 py-3 font-semibold text-emerald-700 text-base hover:bg-emerald-50 active:scale-[.99] transition disabled:opacity-60"
            >
              <Zap className="h-5 w-5" />
              <span>
                {t('tryDemo')}
                <span className="block text-xs font-normal text-gray-500">{t('demoNote')}</span>
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
