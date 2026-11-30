import { useState, useEffect } from 'react';
import { getStrings } from './i18n.js';
import { loadStore } from './store.js';
import { seedPreferences } from './logic/dialog.js';
import { useBilling } from './hooks/useBilling.js';
import LanguageScreen from './screens/LanguageScreen.jsx';
import BillingScreen from './screens/BillingScreen.jsx';
import RestockScreen from './screens/RestockScreen.jsx';
import SummaryScreen from './screens/SummaryScreen.jsx';
import PricesScreen from './screens/PricesScreen.jsx';
import DebugPanel from './components/DebugPanel.jsx';

const NAV_TABS = ['billing', 'restock', 'summary', 'prices'];

export default function App() {
  const [lang, setLang] = useState('hinglish');
  const [screen, setScreen] = useState('language');
  const [store, setStore] = useState(() => loadStore());

  useEffect(() => {
    seedPreferences(store.preferences);
  }, []);

  const billing = useBilling({
    lang,
    store,
    setStore,
    onOpenSummary: () => setScreen('summary'),
  });

  const t = getStrings(lang);

  const handleSelectLanguage = (selectedLang) => {
    setLang(selectedLang);
    setScreen('billing');
  };

  if (screen === 'language') {
    return (
      <LanguageScreen
        lang={lang}
        onSelectLanguage={handleSelectLanguage}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-950 flex flex-col">
      <header className="sticky top-0 z-10 bg-white border-b-2 border-slate-900 px-4 py-2">
        <div className="max-w-md mx-auto flex items-center justify-between gap-2">
          <h1 className="text-2xl font-black text-slate-950 flex items-center gap-2">
            <span aria-hidden="true">🛒</span>
            <span>{t.appName}</span>
          </h1>
          <button
            type="button"
            onClick={() => setScreen('language')}
            className="min-h-[64px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-950 border-2 border-slate-900 font-bold text-[20px] cursor-pointer"
          >
            🌐 {t.nav.language}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-md w-full mx-auto px-4 py-4 pb-28">
        {screen === 'billing' && (
          <BillingScreen lang={lang} billing={billing} />
        )}
        {screen === 'restock' && (
          <RestockScreen lang={lang} store={store} billing={billing} />
        )}
        {screen === 'summary' && (
          <SummaryScreen
            lang={lang}
            store={store}
            onReadAloud={billing.readSummaryAloud}
            onGoRestock={() => setScreen('restock')}
          />
        )}
        {screen === 'prices' && (
          <PricesScreen
            lang={lang}
            store={store}
            setStore={setStore}
            billing={billing}
          />
        )}
        <DebugPanel />
      </main>

      <nav
        aria-label="Primary"
        className="fixed bottom-0 inset-x-0 z-10 bg-white border-t-2 border-slate-900 px-2 py-2"
      >
        <div className="max-w-md mx-auto grid grid-cols-4 gap-2">
          {NAV_TABS.map((tab) => {
            const active = screen === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setScreen(tab)}
                className={`min-h-[64px] px-2 py-2 rounded-xl font-extrabold text-[20px] border-2 transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-950 text-amber-300 border-slate-950'
                    : 'bg-slate-100 text-slate-950 border-slate-900 hover:bg-amber-50'
                }`}
              >
                {t.nav[tab]}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
