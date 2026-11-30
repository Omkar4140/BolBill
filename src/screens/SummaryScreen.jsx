/**
 * SummaryScreen.jsx — Three tabs:
 *   1. "आज का हिसाब" (Today's summary: total sales, top 5, low stock, udhaar, read aloud)
 *   2. "कैश बुक" (Today's chronological cash inflows, totals, Export CSV)
 *   3. "उधार" (Customers with dues, tap for bills & repayments, "पैसे मिले" input + button)
 */
import { useState, useEffect } from 'react';
import { getStrings } from '../i18n.js';
import {
  getTodaySummary,
  getCashBook,
  getCustomerLedgerDetails,
  recordUdhaarPayment,
  cashBookToCsv,
  loadDemoData,
  clearDemoData,
} from '../store.js';

function getItemLabel(item, lang) {
  if (lang === 'mr') return item.marathi || item.name;
  if (lang === 'hi') return item.hindi || item.name;
  return item.name;
}

function formatAmount(val) {
  const num = Number(val) || 0;
  return num % 1 === 0 ? String(num) : num.toFixed(2);
}

function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

function formatDateTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function SummaryScreen({
  lang,
  store,
  setStore,
  initialTab = 'hisaab',
  onReadAloud,
  onGoRestock,
}) {
  const t = getStrings(lang);
  const [tab, setTab] = useState(initialTab);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMsg, setPayMsg] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const summary = getTodaySummary(store);
  const cashBook = getCashBook(store);

  // Include anyone with dues OR past udhaar bills/payments
  const allCustomers = new Set([
    ...Object.keys(store.udhaarLedger || {}),
    ...(store.salesLog || []).filter((s) => s.paymentMode === 'udhaar' && s.customer).map((s) => s.customer),
    ...(store.payments || []).map((p) => p.customer),
  ]);
  const customerList = [...allCustomers]
    .map((cust) => ({ customer: cust, amount: Number(store.udhaarLedger?.[cust]) || 0 }))
    .sort((a, b) => b.amount - a.amount);

  function handleExportCsv() {
    const csv = cashBookToCsv(cashBook);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bolbill-cashbook-${cashBook.date}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function handleReceivePayment(e, customerName) {
    e.preventDefault();
    const amt = parseFloat(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    const { store: nextStore, remainingDue } = recordUdhaarPayment(store, customerName, amt);
    setStore(nextStore);
    setPayAmount('');
    setPayMsg(`✓ ₹${formatAmount(amt)} — ${lang === 'mr' ? 'शिल्लक' : lang === 'hi' ? 'बाकी' : 'Remaining'} ₹${formatAmount(remainingDue)}`);
    setTimeout(() => setPayMsg(''), 3000);
  }

  const tabItems = [
    { id: 'hisaab', label: lang === 'mr' ? 'आजचा हिशोब' : lang === 'hi' ? 'आज का हिसाब' : 'आज का हिसाब' },
    { id: 'cashbook', label: lang === 'mr' ? 'कॅश बुक' : 'कैश बुक' },
    { id: 'udhaar', label: 'उधार' },
  ];

  return (
    <section className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {tabItems.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[64px] px-2 py-2 rounded-2xl border-2 font-extrabold text-[19px] cursor-pointer transition-colors ${
                active
                  ? 'bg-slate-950 text-amber-300 border-slate-950'
                  : 'bg-white text-slate-950 border-slate-900 hover:bg-amber-50'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'hisaab' && (
        <div className="space-y-4">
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
              <p className="text-[20px] font-semibold text-slate-200">{t.summary.salesLabel}</p>
              <p className="mt-1 text-3xl font-black text-amber-300">₹ {formatAmount(summary.totalSales)}</p>
            </div>
            <div className="bg-white border-2 border-slate-900 rounded-2xl p-4">
              <p className="text-[20px] font-semibold text-slate-700">{t.summary.billsLabel}</p>
              <p className="mt-1 text-3xl font-black text-slate-950">{summary.billCount}</p>
            </div>
          </div>

          <div className="bg-white border-2 border-slate-900 rounded-2xl p-4 space-y-3">
            <h3 className="text-[22px] font-extrabold text-slate-950">{t.summary.topItemsTitle}</h3>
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
                      ₹{formatAmount(item.revenue)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bg-white border-2 border-slate-900 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[22px] font-extrabold text-slate-950">{t.summary.lowStockTitle}</h3>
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
                  <li key={item.id} className="flex items-center justify-between gap-2 text-red-800 font-bold text-[20px]">
                    <span>{item.emoji} {getItemLabel(item, lang)}</span>
                    <span>{item.stock} {item.unit}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bg-white border-2 border-slate-900 rounded-2xl p-4 space-y-3">
            <h3 className="text-[22px] font-extrabold text-slate-950">{t.summary.udhaarTitle}</h3>
            {summary.udhaarEntries.length === 0 ? (
              <p className="text-[20px] text-slate-700">{t.summary.noData}</p>
            ) : (
              <ul className="space-y-2">
                {summary.udhaarEntries.map((entry) => (
                  <li key={entry.customer} className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2 last:border-none">
                    <span className="text-[20px] font-bold text-slate-950 capitalize">{entry.customer}</span>
                    <span className="text-[22px] font-black text-red-700">₹{formatAmount(entry.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === 'cashbook' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-2xl font-black text-slate-950">
              {lang === 'mr' ? 'कॅश बुक' : lang === 'hi' ? 'कैश बुक' : 'Cash Book'}
            </h2>
            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[64px] px-4 py-2 rounded-2xl bg-slate-950 text-amber-300 font-extrabold text-[18px] cursor-pointer"
            >
              📥 Export CSV
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="bg-emerald-700 text-white rounded-2xl p-3">
              <p className="text-[16px] font-bold">Cash In</p>
              <p className="text-2xl font-black">₹{formatAmount(cashBook.cashIn)}</p>
            </div>
            <div className="bg-amber-400 text-slate-950 border-2 border-slate-950 rounded-2xl p-3">
              <p className="text-[16px] font-bold">Udhaar</p>
              <p className="text-2xl font-black">₹{formatAmount(cashBook.udhaarGiven)}</p>
            </div>
            <div className="bg-white border-2 border-slate-900 rounded-2xl p-3">
              <p className="text-[16px] font-bold text-slate-700">Total Sales</p>
              <p className="text-2xl font-black text-slate-950">₹{formatAmount(cashBook.totalSales)}</p>
            </div>
          </div>

          <div className="bg-white border-2 border-slate-900 rounded-2xl p-4 space-y-3">
            {cashBook.entries.length === 0 ? (
              <p className="text-[20px] text-slate-700">{t.summary.noData}</p>
            ) : (
              <ul className="divide-y divide-slate-200">
                {cashBook.entries.map((entry) => (
                  <li key={entry.id} className="py-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[20px] font-bold text-slate-950 truncate">
                        {entry.customer || 'walk-in'}{' '}
                        <span className="text-[16px] font-semibold text-slate-600">
                          ({entry.kind === 'repayment' ? 'Udhaar Jama' : 'Cash'})
                        </span>
                      </p>
                      <p className="text-[16px] text-slate-600">{formatTime(entry.timestamp)}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[20px] font-extrabold text-emerald-800">
                        +₹{formatAmount(entry.amount)}
                      </p>
                      <p className="text-[16px] font-bold text-slate-700">
                        Bal: ₹{formatAmount(entry.runningTotal)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === 'udhaar' && (
        <div className="space-y-4">
          <h2 className="text-2xl font-black text-slate-950">{t.summary.udhaarTitle}</h2>

          {payMsg && (
            <div className="bg-emerald-50 border-2 border-emerald-700 rounded-2xl p-4 text-[20px] font-bold text-emerald-950">
              {payMsg}
            </div>
          )}

          {customerList.length === 0 ? (
            <div className="bg-white border-2 border-slate-900 rounded-2xl p-4">
              <p className="text-[20px] text-slate-700">{t.summary.noData}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {customerList.map((entry) => {
                const isOpen = selectedCustomer === entry.customer;
                const details = isOpen ? getCustomerLedgerDetails(store, entry.customer) : null;
                return (
                  <div key={entry.customer} className="bg-white border-2 border-slate-900 rounded-2xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCustomer(isOpen ? null : entry.customer);
                        setPayAmount('');
                      }}
                      className="w-full min-h-[68px] px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-amber-50 cursor-pointer"
                    >
                      <span className="text-[22px] font-black text-slate-950 capitalize truncate">
                        👤 {entry.customer}
                      </span>
                      <span className={`text-[22px] font-black shrink-0 ${entry.amount > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                        ₹{formatAmount(entry.amount)} {isOpen ? '▲' : '▼'}
                      </span>
                    </button>

                    {isOpen && details && (
                      <div className="border-t-2 border-slate-200 p-4 space-y-4 bg-slate-50">
                        <form onSubmit={(e) => handleReceivePayment(e, entry.customer)} className="space-y-2">
                          <label className="block text-[18px] font-bold text-slate-900">
                            {lang === 'mr' ? 'मिळालेली रक्कम (₹)' : lang === 'hi' ? 'मिली रकम (₹)' : 'Amount received (₹)'}
                          </label>
                          <div className="flex gap-2">
                            <input
                              type="number"
                              min="1"
                              step="any"
                              value={payAmount}
                              onChange={(e) => setPayAmount(e.target.value)}
                              placeholder="200"
                              className="flex-1 min-h-[64px] px-4 py-3 rounded-xl bg-white border-2 border-slate-900 text-[22px] font-bold text-slate-950"
                            />
                            <button
                              type="submit"
                              className="min-h-[64px] px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-[20px] shrink-0 cursor-pointer"
                            >
                              पैसे मिले
                            </button>
                          </div>
                        </form>

                        <div className="space-y-2">
                          <h4 className="text-[18px] font-black text-slate-900">
                            📒 {lang === 'mr' ? 'उधार बिले' : lang === 'hi' ? 'उधार बिल' : 'Udhaar Bills'} ({details.bills.length})
                          </h4>
                          {details.bills.length === 0 ? (
                            <p className="text-[18px] text-slate-600">{t.summary.noData}</p>
                          ) : (
                            <ul className="space-y-1 text-[18px]">
                              {details.bills.map((b) => (
                                <li key={b.id} className="flex justify-between gap-2 bg-white p-2 rounded-lg border border-slate-200">
                                  <span className="truncate">{formatDateTime(b.timestamp)}</span>
                                  <span className="font-bold text-red-700 shrink-0">₹{formatAmount(b.total)}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="space-y-2">
                          <h4 className="text-[18px] font-black text-slate-900">
                            💵 {lang === 'mr' ? 'जमा रक्कम' : lang === 'hi' ? 'जमा हुए पैसे' : 'Repayments'} ({details.repayments.length})
                          </h4>
                          {details.repayments.length === 0 ? (
                            <p className="text-[18px] text-slate-600">{t.summary.noData}</p>
                          ) : (
                            <ul className="space-y-1 text-[18px]">
                              {details.repayments.map((p) => (
                                <li key={p.id} className="flex justify-between gap-2 bg-white p-2 rounded-lg border border-slate-200">
                                  <span>{formatDateTime(p.timestamp)}</span>
                                  <span className="font-bold text-emerald-800 shrink-0">-₹{formatAmount(p.amount)}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="pt-2 text-center">
        {store.sampleLoaded ? (
          <button
            type="button"
            onClick={() => setStore((prev) => clearDemoData(prev))}
            className="text-[18px] font-bold text-red-700 underline cursor-pointer"
          >
            Clear demo data
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setStore((prev) => loadDemoData(prev))}
            className="text-[18px] font-bold text-slate-700 underline cursor-pointer"
          >
            Load demo data
          </button>
        )}
      </div>
    </section>
  );
}
