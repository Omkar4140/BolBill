/**
 * PricesScreen.jsx — tap-edit, voice-edit ("Aashirvaad atta 250"),
 * and skip ("price needed" asked at first sale).
 */
import { useState } from 'react';
import { getStrings } from '../i18n.js';
import { getCatalogueItems, updateItemPrice } from '../store.js';

function getItemName(item, lang) {
  if (lang === 'mr') return item.marathi;
  if (lang === 'hi') return item.hindi;
  return item.english;
}

export default function PricesScreen({ lang, store, setStore, billing }) {
  const t = getStrings(lang);
  const items = getCatalogueItems(store);
  const [editingId, setEditingId] = useState(null);
  const [draftPrice, setDraftPrice] = useState('');
  const [voiceText, setVoiceText] = useState('');
  const [search, setSearch] = useState('');

  const { infoMsg, isListening, hasMic, handleText, startListening, stopListening } = billing;

  function startEdit(item) {
    setEditingId(item.id);
    setDraftPrice(item.price == null ? '' : String(item.price));
  }

  function saveEdit(itemId) {
    const parsed = parseFloat(draftPrice);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    setStore((prev) => updateItemPrice(prev, itemId, parsed));
    setEditingId(null);
    setDraftPrice('');
  }

  function skipPrice(itemId) {
    setStore((prev) => updateItemPrice(prev, itemId, null));
    setEditingId(null);
    setDraftPrice('');
  }

  function submitVoicePrice(e) {
    e.preventDefault();
    if (!voiceText.trim()) return;
    handleText(voiceText.trim());
    setVoiceText('');
  }

  const filtered = search.trim()
    ? items.filter((it) =>
        `${it.english} ${it.hindi} ${it.marathi}`.toLowerCase().includes(search.toLowerCase())
      )
    : items;

  return (
    <section className="space-y-4">
      <div className="bg-white border-2 border-slate-900 rounded-2xl p-4 space-y-1">
        <h2 className="text-2xl font-black text-slate-950">{t.prices.title}</h2>
        <p className="text-[20px] text-slate-700">{t.prices.subtitle}</p>
        <p className="text-[20px] font-bold text-slate-950">{t.prices.voiceHint}</p>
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

      <form onSubmit={submitVoicePrice} className="flex gap-2">
        <input
          type="text"
          value={voiceText}
          onChange={(e) => setVoiceText(e.target.value)}
          placeholder="Aashirvaad atta 250"
          className="flex-1 min-h-[64px] px-4 py-3 rounded-2xl bg-white text-slate-950 border-2 border-slate-900 text-[20px] font-semibold"
        />
        <button
          type="submit"
          className="min-h-[64px] px-5 rounded-2xl bg-slate-950 text-amber-300 font-black text-[22px] border-2 border-slate-900 cursor-pointer"
        >
          →
        </button>
      </form>

      {infoMsg && (
        <div className="bg-emerald-50 border-2 border-emerald-700 rounded-2xl p-4 text-[20px] font-bold text-emerald-950">
          ✓ {infoMsg}
        </div>
      )}

      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={lang === 'mr' ? 'सामान शोधा...' : lang === 'hi' ? 'सामान खोजें...' : 'Item search karein...'}
        className="w-full min-h-[64px] px-4 py-3 rounded-2xl bg-white text-slate-950 border-2 border-slate-400 text-[20px]"
      />

      <div className="space-y-3">
        {filtered.map((item) => {
          const isEditing = editingId === item.id;
          return (
            <div
              key={item.id}
              className="bg-white border-2 border-slate-900 rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-3xl shrink-0" aria-hidden="true">
                    {item.emoji}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[20px] font-bold text-slate-950 truncate">
                      {getItemName(item, lang)}
                    </p>
                    {item.price == null ? (
                      <span className="inline-block mt-1 px-3 py-1 rounded-lg bg-red-100 border border-red-600 text-red-800 font-extrabold text-[20px]">
                        ⚠ {t.prices.priceNeeded}
                      </span>
                    ) : (
                      <p className="text-[20px] font-extrabold text-emerald-800">
                        ₹ {item.price} / {item.unit}
                      </p>
                    )}
                  </div>
                </div>

                {!isEditing && (
                  <button
                    type="button"
                    onClick={() => startEdit(item)}
                    className="min-h-[64px] px-4 py-3 rounded-xl bg-slate-950 text-white font-bold text-[20px] shrink-0 cursor-pointer"
                  >
                    {t.prices.editBtn}
                  </button>
                )}
              </div>

              {isEditing && (
                <div className="space-y-2">
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={draftPrice}
                    onChange={(e) => setDraftPrice(e.target.value)}
                    placeholder="₹"
                    className="w-full min-h-[64px] px-4 py-3 rounded-xl bg-slate-50 border-2 border-slate-900 text-[22px] font-bold text-slate-950"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => saveEdit(item.id)}
                      className="min-h-[64px] px-4 py-3 rounded-xl bg-emerald-700 text-white font-extrabold text-[20px] cursor-pointer"
                    >
                      ✓ {t.prices.saveBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => skipPrice(item.id)}
                      className="min-h-[64px] px-4 py-3 rounded-xl bg-amber-200 text-slate-950 border-2 border-slate-900 font-bold text-[20px] cursor-pointer"
                    >
                      {t.prices.skipBtn}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
