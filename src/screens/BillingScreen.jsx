/**
 * BillingScreen.jsx — wired billing screen with confirm, demo, dialog cards, and tap-grid.
 */
import { useState, useRef } from 'react';
import { getStrings } from '../i18n.js';
import ItemCard from '../components/ItemCard.jsx';
import PendingQuestionCard from '../components/PendingQuestionCard.jsx';
import TapGrid from '../components/TapGrid.jsx';
import HoldToTalkButton from '../components/HoldToTalkButton.jsx';

function isDemoParamEnabled() {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('demo') === '1') return true;
    return window.location.hash.includes('demo=1');
  } catch {
    return false;
  }
}

export default function BillingScreen({ lang, billing }) {
  const t = getStrings(lang);
  const {
    bill,
    heardText,
    statusMsg,
    infoMsg,
    spokenFallbackText,
    isListening,
    hasMic,
    pendingQuestion,
    showTapGrid,
    whatsappUrl,
    shareInfo,
    shareReceipt,
    hasSampleData,
    loadSampleShopData,
    resetSampleShopData,
    demoStepLabel,
    handleText,
    confirmBill,
    startListening,
    stopListening,
    runDemo,
    resetBill,
    removeItemById,
    selectFromTapGrid,
    closeTapGrid,
  } = billing;

  const [inputText, setInputText] = useState('');
  const [editingHeard, setEditingHeard] = useState(false);
  const [heardDraft, setHeardDraft] = useState('');
  const inputRef = useRef(null);

  const tryChips =
    lang === 'mr'
      ? ['दोन किलो साखर आणि एक डझन अंडी द्या', 'दो किलो आटा, एक लीटर तेल', '५० पॅकेट मॅगी जोडा']
      : lang === 'hi'
        ? ['दो किलो आटा, एक लीटर तेल', 'तीन मैगी और आधा किलो चाय पत्ती', '५० पैकेट मैगी जोड़ो']
        : ['Do kilo atta, ek litre tel', 'Teen Maggi aur aadha kilo chai patti', '50 packet Maggi add karo'];

  function submitInput(e) {
    e.preventDefault();
    const val = inputText.trim();
    if (!val) return;
    handleText(val);
    setInputText('');
  }

  function startEditHeard() {
    setHeardDraft(heardText || '');
    setEditingHeard(true);
  }

  function submitEditedHeard(e) {
    e.preventDefault();
    const val = heardDraft.trim();
    setEditingHeard(false);
    if (!val) return;
    handleText(val);
  }

  function handleChipTap(chip) {
    setInputText(chip);
    handleText(chip);
    setInputText('');
  }

  return (
    <section className="space-y-4">
      {/* Heard text bar (tap to edit) */}
      <div className="bg-white border-2 border-slate-900 rounded-2xl p-4 shadow-sm min-h-[72px]">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[20px] font-bold text-slate-700">{t.billing.heardLabel}</p>
          {heardText && !editingHeard && (
            <button
              type="button"
              onClick={startEditHeard}
              className="px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-900 text-[16px] font-bold text-slate-900 cursor-pointer"
            >
              ✎ {lang === 'mr' ? 'बदला' : lang === 'hi' ? 'सुधारें' : 'Edit'}
            </button>
          )}
        </div>

        {editingHeard ? (
          <form onSubmit={submitEditedHeard} className="mt-2 flex gap-2">
            <input
              type="text"
              value={heardDraft}
              onChange={(e) => setHeardDraft(e.target.value)}
              autoFocus
              aria-label={t.billing.heardLabel}
              className="flex-1 min-h-[64px] px-3 py-2 rounded-xl bg-slate-50 border-2 border-slate-900 text-[20px] font-semibold text-slate-950"
            />
            <button
              type="submit"
              className="min-h-[64px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-[20px] shrink-0 cursor-pointer"
            >
              {lang === 'mr' ? 'पाठवा' : lang === 'hi' ? 'भेजें' : 'Send'}
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={startEditHeard}
            className="mt-1 w-full text-left text-[22px] font-semibold text-slate-950 break-words cursor-pointer"
          >
            {heardText || <span className="text-slate-400">{t.billing.heardPlaceholder}</span>}
          </button>
        )}
      </div>

      {statusMsg && (
        <div
          role="alert"
          className="bg-red-50 border-2 border-red-600 rounded-2xl p-4 text-[20px] font-semibold text-red-800"
        >
          {statusMsg}
        </div>
      )}

      {infoMsg && (
        <div className="bg-emerald-50 border-2 border-emerald-700 rounded-2xl p-4 text-[20px] font-bold text-emerald-950">
          ✓ {infoMsg}
        </div>
      )}

      {whatsappUrl && (
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full min-h-[64px] px-5 py-4 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white border-2 border-emerald-950 font-extrabold text-[20px] flex items-center justify-center gap-2"
        >
          💬 {t.billing.whatsappSendBtn}
        </a>
      )}

      {shareInfo && (
        <button
          type="button"
          onClick={shareReceipt}
          className="w-full min-h-[64px] px-5 py-4 rounded-2xl bg-slate-950 hover:bg-slate-800 text-amber-300 border-2 border-slate-950 font-extrabold text-[20px] flex items-center justify-center gap-2 cursor-pointer"
        >
          📤 {lang === 'mr' ? 'पावती शेअर / कॉपी करा' : lang === 'hi' ? 'रसीद शेयर / कॉपी करें' : 'Share / Copy Receipt Link'}
        </button>
      )}

      {spokenFallbackText && (
        <div className="bg-amber-50 border-2 border-amber-500 rounded-2xl p-4 text-[20px] font-semibold text-slate-950">
          🔊 {spokenFallbackText}
        </div>
      )}

      <PendingQuestionCard
        pendingQuestion={pendingQuestion}
        lang={lang}
        isListening={isListening}
        onAnswer={(ans) => handleText(ans)}
      />

      {showTapGrid && (
        <TapGrid
          lang={lang}
          onSelect={selectFromTapGrid}
          onClose={closeTapGrid}
        />
      )}

      {bill.items.length === 0 ? (
        <div className="space-y-3">
          <div className="bg-white border-2 border-slate-300 rounded-2xl p-5 min-h-[120px] flex flex-col justify-center items-center text-center space-y-2">
            <span className="text-4xl" aria-hidden="true">🧾</span>
            <p className="text-[20px] font-medium text-slate-800">{t.billing.emptyItems}</p>
          </div>
          <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-3 space-y-2">
            <p className="text-[18px] font-extrabold text-slate-800">
              {lang === 'mr' ? 'असे बोलून पहा:' : lang === 'hi' ? 'बोल कर देखें:' : 'Try saying:'}
            </p>
            <div className="flex flex-wrap gap-2">
              {tryChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleChipTap(chip)}
                  className="min-h-[64px] px-4 py-2 rounded-xl bg-white hover:bg-amber-100 border-2 border-slate-900 text-[18px] font-bold text-slate-950 text-left cursor-pointer"
                >
                  “{chip}”
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {bill.items.map((item) => (
            <ItemCard
              key={item.id}
              item={item}
              lang={lang}
              onRemove={removeItemById}
            />
          ))}
        </div>
      )}

      <div
        className={`rounded-2xl p-5 flex items-center justify-between ${
          bill.bigNumberFlag
            ? 'bg-amber-400 text-slate-950 border-2 border-slate-950'
            : 'bg-slate-950 text-white'
        }`}
      >
        <span className="text-[22px] font-bold">{t.billing.totalLabel}</span>
        <span className={`text-4xl font-black ${bill.bigNumberFlag ? 'text-slate-950' : 'text-amber-300'}`}>
          ₹ {bill.total % 1 === 0 ? bill.total : bill.total.toFixed(2)}
        </span>
      </div>

      <div className="space-y-3">
        {hasMic ? (
          <HoldToTalkButton
            lang={lang}
            isListening={isListening}
            startListening={startListening}
            stopListening={stopListening}
          />
        ) : (
          <div className="bg-slate-200 border-2 border-slate-500 rounded-2xl p-4 text-[20px] font-semibold text-slate-700 text-center">
            🚫 {lang === 'mr' ? 'माइक उपलब्ध नाही' : lang === 'hi' ? 'माइक उपलब्ध नहीं' : 'Mic available nahi'}
          </div>
        )}

        <form onSubmit={submitInput} className="flex gap-2">
          <input
            ref={inputRef}
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={t.billing.inputPlaceholder}
            aria-label={t.billing.inputPlaceholder}
            className="flex-1 min-h-[64px] px-4 py-3 rounded-2xl bg-white text-slate-950 placeholder:text-slate-500 border-2 border-slate-900 text-[20px] font-semibold"
          />
          <button
            type="submit"
            aria-label="Submit"
            className="min-h-[64px] px-5 rounded-2xl bg-slate-950 text-amber-300 font-black text-[22px] border-2 border-slate-900 cursor-pointer"
          >
            →
          </button>
        </form>

        <div className="grid grid-cols-1 gap-3">
          <button
            type="button"
            onClick={confirmBill}
            disabled={bill.items.length === 0}
            className="w-full min-h-[68px] px-5 py-4 rounded-2xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white border-2 border-emerald-950 font-extrabold text-[22px] cursor-pointer"
          >
            ✓ {t.billing.confirmBtn}
          </button>

          <button
            type="button"
            onClick={runDemo}
            className="w-full min-h-[64px] px-5 py-3 rounded-2xl bg-white hover:bg-slate-100 text-slate-950 border-2 border-slate-900 font-bold text-[20px] cursor-pointer flex items-center justify-between"
          >
            <span>▶ {t.billing.demoBtn}</span>
            <span className="text-[20px] font-extrabold text-slate-700">{demoStepLabel}</span>
          </button>

          {isDemoParamEnabled() && (
            <div className={`grid gap-2 ${hasSampleData ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <button
                type="button"
                onClick={loadSampleShopData}
                className="w-full min-h-[64px] px-4 py-3 rounded-2xl bg-amber-100 hover:bg-amber-200 text-slate-950 border-2 border-slate-900 font-bold text-[18px] cursor-pointer"
              >
                Load demo data
              </button>
              {hasSampleData && (
                <button
                  type="button"
                  onClick={resetSampleShopData}
                  className="w-full min-h-[64px] px-4 py-3 rounded-2xl bg-red-50 hover:bg-red-100 text-red-800 border-2 border-red-600 font-bold text-[18px] cursor-pointer"
                >
                  Clear demo data
                </button>
              )}
            </div>
          )}

          {bill.items.length > 0 && (
            <button
              type="button"
              onClick={resetBill}
              className="w-full min-h-[64px] px-5 py-3 rounded-2xl bg-red-50 hover:bg-red-100 text-red-800 border-2 border-red-600 font-bold text-[20px] cursor-pointer"
            >
              🗑 {lang === 'mr' ? 'बिल रद्द करा' : lang === 'hi' ? 'बिल रद्द करें' : 'Bill reset karein'}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
