/**
 * SummaryScreen.jsx — "Aaj ka hisaab" showing total sales, top 5 items,
 * low stock (< 5), and udhaar ledger with Devanagari read-aloud.
 */
import { getStrings } from '../i18n.js';
import { getTodaySummary } from '../store.js';

function getItemLabel(item, lang) {
  if (lang === 'mr') return item.marathi || item.name;
  if (lang === 'hi') return item.hindi || item.name;
  return item.name;
}

export default function SummaryScreen({ lang, store, onReadAloud, onGoRestock }) {
  const t = getStrings(lang);
  const summary = getTodaySummary(store);

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-2xl font-black text-slate-950">{t.summary.title}</h2>
        <button
          type="button"
          onClick={() => onReadAloud(store)}
          className="min-h-[64px] px-4 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 border-2 border-slate-950 font-extrabold text-[20px] cursor-pointer"
        >
          🔊 {t.summary.readAloudBtn}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="bg-slate-950 text-white rounded-2xl p-4">
          <p className="text-[20px] font-semibold text-slate-200">
            {t.summary.salesLabel}
          </p>
          <p className="mt-1 text-3xl font-black text-amber-300">
            ₹ {summary.totalSales % 1 === 0 ? summary.totalSales : summary.totalSales.toFixed(2)}
          </p>
        </div>
        <div className="bg-white border-2 border-slate-900 rounded-2xl p-4">
          <p className="text-[20px] font-semibold text-slate-700">
            {t.summary.billsLabel}
          </p>
          <p className="mt-1 text-3xl font-black text-slate-950">
            {summary.billCount}
          </p>
        </div>
      </div>

      <div className="bg-white border-2 border-slate-900 rounded-2xl p-4 space-y-3">
        <h3 className="text-[22px] font-extrabold text-slate-950">
          {t.summary.topItemsTitle}
        </h3>
        {summary.topItems.length === 0 ? (
          <p className="text-[20px] text-slate-700">{t.summary.noData}</p>
        ) : (
          <ul className="space-y-2">
            {summary.topItems.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2 last:border-none"
              >
                <span className="text-[20px] font-bold text-slate-950 truncate">
                  {item.emoji} {getItemLabel(item, lang)} ({item.qty})
                </span>
                <span className="text-[20px] font-extrabold text-emerald-800 shrink-0">
                  ₹{item.revenue}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="bg-white border-2 border-slate-900 rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[22px] font-extrabold text-slate-950">
            {t.summary.lowStockTitle}
          </h3>
          {summary.lowStock.length > 0 && (
            <button
              type="button"
              onClick={onGoRestock}
              className="min-h-[64px] px-4 py-2 rounded-xl bg-amber-400 text-slate-950 border-2 border-slate-950 font-bold text-[20px] cursor-pointer"
            >
              {t.nav.restock} →
            </button>
          )}
        </div>
        {summary.lowStock.length === 0 ? (
          <p className="text-[20px] text-slate-700">✓ {t.summary.noData}</p>
        ) : (
          <ul className="space-y-2">
            {summary.lowStock.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 text-red-800 font-bold text-[20px]"
              >
                <span>{item.emoji} {getItemLabel(item, lang)}</span>
                <span>{item.stock} {item.unit}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="bg-white border-2 border-slate-900 rounded-2xl p-4 space-y-3">
        <h3 className="text-[22px] font-extrabold text-slate-950">
          {t.summary.udhaarTitle}
        </h3>
        {summary.udhaarEntries.length === 0 ? (
          <p className="text-[20px] text-slate-700">{t.summary.noData}</p>
        ) : (
          <ul className="space-y-2">
            {summary.udhaarEntries.map((entry) => (
              <li
                key={entry.customer}
                className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2 last:border-none"
              >
                <span className="text-[20px] font-bold text-slate-950 capitalize">
                  {entry.customer}
                </span>
                <span className="text-[22px] font-black text-red-700">
                  ₹{entry.amount}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
