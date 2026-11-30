/**
 * RestockScreen.jsx — voice, text, and tap restocking backed by store.js.
 */
import { useState } from 'react';
import { getStrings } from '../i18n.js';
import { getCatalogueItems } from '../store.js';
import PendingQuestionCard from '../components/PendingQuestionCard.jsx';

function getItemName(item, lang) {
  if (lang === 'mr') return item.marathi;
  if (lang === 'hi') return item.hindi;
  return `${item.hindi} (${item.english})`;
}

export default function RestockScreen({ lang, store, billing }) {
  const t = getStrings(lang);
  const items = getCatalogueItems(store);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');

  const {
    infoMsg,
    statusMsg,
    pendingQuestion,
    isListening,
    hasMic,
    handleText,
    startListening,
    stopListening,
  } = billing;

  function submitVoiceText(e) {
    e.preventDefault();
    if (!text.trim()) return;
    handleText(text.trim());
    setText('');
  }

  function quickAdd(item, qty) {
    handleText(`${qty} ${item.unit} ${item.english} add karo`);
  }

  const filtered = search.trim()
    ? items.filter((it) =>
        `${it.english} ${it.hindi} ${it.marathi}`.toLowerCase().includes(search.toLowerCase())
      )
    : items;

  return (
    <section className="space-y-4">
      <div className="bg-amber-100 border-2 border-slate-900 rounded-2xl p-4 space-y-1">
        <h2 className="text-2xl font-black text-slate-950">{t.restock.title}</h2>
        <p className="text-[20px] font-medium text-slate-800">{t.restock.subtitle}</p>
        <p className="text-[20px] font-bold text-slate-950">{t.restock.voiceHint}</p>
      </div>

      {hasMic && (
        <button
          type="button"
          onPointerDown={(e) => { e.preventDefault(); startListening(); }}
          onPointerUp={(e) => { e.preventDefault(); stopListening(); }}
          onPointerLeave={(e) => { e.preventDefault(); stopListening(); }}
          className={`w-full min-h-[68px] px-5 py-3 rounded-2xl border-2 border-slate-950 font-black text-[20px] flex items-center justify-center gap-3 cursor-pointer ${
            isListening ? 'bg-red-600 text-white animate-pulse' : 'bg-amber-400 text-slate-950'
          }`}
        >
          <span>{isListening ? '🔴' : '🎤'}</span>
          <span>{t.billing.holdToTalk}</span>
        </button>
      )}

      <form onSubmit={submitVoiceText} className="flex gap-2">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t.restock.inputPlaceholder}
          className="flex-1 min-h-[64px] px-4 py-3 rounded-2xl bg-white text-slate-950 border-2 border-slate-900 text-[20px] font-semibold"
        />
        <button
          type="submit"
          className="min-h-[64px] px-5 rounded-2xl bg-slate-950 text-amber-300 font-black text-[22px] border-2 border-slate-900 cursor-pointer"
        >
          →
        </button>
      </form>

      {statusMsg && (
        <div className="bg-red-50 border-2 border-red-600 rounded-2xl p-4 text-[20px] font-semibold text-red-800">
          {statusMsg}
        </div>
      )}

      {infoMsg && (
        <div className="bg-emerald-50 border-2 border-emerald-700 rounded-2xl p-4 text-[20px] font-bold text-emerald-950">
          ✓ {infoMsg}
        </div>
      )}

      <PendingQuestionCard
        pendingQuestion={pendingQuestion}
        lang={lang}
        onAnswer={(ans) => handleText(ans)}
      />

      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={lang === 'mr' ? 'सामान शोधा...' : lang === 'hi' ? 'सामान खोजें...' : 'Item search karein...'}
        className="w-full min-h-[64px] px-4 py-3 rounded-2xl bg-white text-slate-950 border-2 border-slate-400 text-[20px]"
      />

      <div className="space-y-3">
        {filtered.map((item) => (
          <div
            key={item.id}
            className="bg-white border-2 border-slate-900 rounded-2xl p-4 space-y-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="text-3xl shrink-0" aria-hidden="true">
                {item.emoji}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[20px] font-bold text-slate-950 truncate">
                  {getItemName(item, lang)}
                </p>
                <p
                  className={`text-[20px] font-bold ${
                    item.stock < 5 ? 'text-red-700' : 'text-slate-700'
                  }`}
                >
                  {t.restock.stockLabel}: {item.stock} {item.unit}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[10, 20, 50].map((qty) => (
                <button
                  key={qty}
                  type="button"
                  onClick={() => quickAdd(item, qty)}
                  className="min-h-[64px] px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-[20px] cursor-pointer"
                >
                  +{qty}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
