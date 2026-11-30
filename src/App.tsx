import { useEffect, useState } from 'react';
import { Mic, History, ShoppingCart, LogOut, Loader2 } from 'lucide-react';
import { LanguageProvider, useLang } from './i18n/LanguageContext';
import { LanguageSelector } from './components/LanguageSelector';
import { AuthScreen } from './components/AuthScreen';
import { NewBillScreen } from './components/NewBillScreen';
import { HistoryScreen } from './components/HistoryScreen';
import { PurchaseScreen } from './components/PurchaseScreen';
import { api } from './lib/api';
import type { User } from '../shared/types';

type Tab = 'bill' | 'history' | 'purchases';

function Shell({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const { t } = useLang();
  const [tab, setTab] = useState<Tab>('bill');

  const tabs: { id: Tab; label: string; icon: typeof Mic }[] = [
    { id: 'bill', label: t('newBill'), icon: Mic },
    { id: 'history', label: t('history'), icon: History },
    { id: 'purchases', label: t('purchases'), icon: ShoppingCart },
  ];

  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      <header className="sticky top-0 z-40 bg-emerald-800 text-white shadow-md">
        <div className="max-w-lg mx-auto px-4 py-3 flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold leading-tight">{t('appName')}</h1>
            <p className="text-xs text-emerald-100">{user.shopName}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="scale-90 origin-right">
              <LanguageSelector />
            </div>
            <button
              type="button"
              onClick={onSignOut}
              aria-label={t('logout')}
              className="rounded-full p-2 hover:bg-white/10 transition"
            >
              <LogOut className="h-5 w-5" />
            </button>
          </div>
        </div>
      </header>

      <main className="pt-4">
        {tab === 'bill' && <NewBillScreen />}
        {tab === 'history' && <HistoryScreen />}
        {tab === 'purchases' && <PurchaseScreen />}
      </main>

      <nav className="fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-gray-200 shadow-[0_-2px_10px_rgba(0,0,0,0.05)]">
        <div className="max-w-lg mx-auto grid grid-cols-3">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex flex-col items-center gap-1 py-3 text-xs font-semibold transition-colors ${
                tab === id ? 'text-emerald-700' : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              <Icon className="h-6 w-6" />
              {label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

function Root() {
  const [user, setUser] = useState<User | null | 'loading'>('loading');

  useEffect(() => {
    api.me()
      .then(setUser)
      .catch(() => setUser(null));
  }, []);

  if (user === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-emerald-900">
        <Loader2 className="h-10 w-10 animate-spin text-white" />
      </div>
    );
  }

  if (!user) return <AuthScreen onAuthed={setUser} />;

  return (
    <Shell
      user={user}
      onSignOut={async () => {
        await api.logout().catch(() => {});
        setUser(null);
      }}
    />
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <Root />
    </LanguageProvider>
  );
}
