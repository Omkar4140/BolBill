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
import ReceiptScreen from './screens/ReceiptScreen.jsx';
import DebugPanel from './components/DebugPanel.jsx';

const NAV_TABS = ['billing', 'restock', 'summary', 'prices'];

function MainApp() {
  const [lang, setLang] = useState('hinglish');
  const [screen, setScreen] = useState('language');
  const [summaryTab, setSummaryTab] = useState('hisaab');
  const [openShopProfile, setOpenShopProfile] = useState(false);
  const [store, setStore] = useState(() => loadStore());

  useEffect(() => {
    seedPreferences(store.preferences);
  }, []);

  const billing = useBilling({
    lang,
    store,
    setStore,
    onOpenSummary: (tab = 'hisaab') => {
      setSummaryTab(tab);
      setScreen('summary');
    },
  });

  const t = getStrings(lang);

  const handleSelectLanguage = (selectedLang) => {
    setLang(selectedLang);
    setScreen('billing');
  };

  const openShopSettings = () => {
    setOpenShopProfile(true);
    setScreen('prices');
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
          <h1 className="text-2xl font-black text-slate-950 flex items-center gap-2 min-w-0 truncate">
            <span aria-hidden="true">🛒</span>
            <span className="truncate">{t.appName}</span>
          </h1>
          <div className="flex items-center gap-2 shrink-0">
            {screen === 'billing' && (
              <button
                type="button"
                onClick={openShopSettings}
                title="दुकान की जानकारी"
                className="min-h-[64px] px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-slate-950 border-2 border-slate-900 font-bold text-[18px] cursor-pointer"
              >
                🏪 {lang === 'mr' ? 'दुकान' : lang === 'hi' ? 'दुकान' : 'Shop'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setScreen('language')}
              className="min-h-[64px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-950 border-2 border-slate-900 font-bold text-[18px] cursor-pointer"
            >
              🌐 {t.nav.language}
            </button>
          </div>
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
            setStore={setStore}
            initialTab={summaryTab}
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
            openShopProfile={openShopProfile}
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
                onClick={() => {
                  setOpenShopProfile(false);
                  setScreen(tab);
                }}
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

export default function App() {
  const [hash, setHash] = useState(() => (typeof window !== 'undefined' ? window.location.hash : ''));

  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (hash.startsWith('#/r/')) {
    return <ReceiptScreen payload={hash.slice(4)} />;
  }

  return <MainApp />;
}
