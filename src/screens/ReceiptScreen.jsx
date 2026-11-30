/**
 * ReceiptScreen.jsx — customer read-only receipt view rendered on #/r/<payload>.
 * Self-contained: decodes URL payload directly and never reads owner's localStorage.
 */
import { useState } from 'react';
import { decodeReceipt } from '../logic/receipt.js';

function formatDateTime(dt) {
  if (!dt) return '';
  const d = new Date(dt);
  if (Number.isNaN(d.getTime())) return String(dt);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatMoney(val) {
  const num = Number(val) || 0;
  return num % 1 === 0 ? String(num) : num.toFixed(2);
}

export default function ReceiptScreen({ payload }) {
  const receipt = decodeReceipt(payload);
  const [copiedMsg, setCopiedMsg] = useState('');

  if (!receipt) {
    return (
      <main className="min-h-screen bg-slate-50 text-slate-950 flex items-center justify-center px-4 py-8">
        <div className="max-w-md w-full bg-white border-2 border-slate-900 rounded-2xl p-6 text-center space-y-3">
          <p className="text-3xl">🧾</p>
          <h1 className="text-2xl font-black">Invalid Receipt Link</h1>
          <p className="text-[20px] text-slate-700">
            रसीद लिंक गलत या अधूरा है।
          </p>
        </div>
      </main>
    );
  }

  const items = Array.isArray(receipt.it) ? receipt.it : [];
  const buyAgain = Array.isArray(receipt.ba) ? receipt.ba.slice(0, 3) : [];
  const paymentLabel = receipt.pm === 'udhaar' ? 'Udhaar / Credit' : 'Cash';

  async function handleShare() {
    const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
    const shareText = `${receipt.sn || 'My Kirana Store'} — Cash Memo / Receipt: ₹${formatMoney(receipt.tot)}`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: receipt.sn || 'Receipt', text: shareText, url: shareUrl });
        return;
      } catch {
        // user cancelled or unavailable -> try clipboard
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedMsg('Link copied!');
        setTimeout(() => setCopiedMsg(''), 2500);
      } catch {
        setCopiedMsg(shareUrl);
      }
    }
  }

  return (
    <main className="min-h-screen bg-slate-100 text-slate-950 px-3 py-6 print:bg-white print:p-0">
      <div className="max-w-md mx-auto space-y-4">
        <article className="bg-white border-2 border-slate-900 rounded-2xl p-5 space-y-4 shadow-sm print:border-none print:shadow-none">
          <header className="text-center border-b-2 border-dashed border-slate-300 pb-4 space-y-1">
            <p className="text-sm font-extrabold uppercase tracking-wider text-slate-700">
              Cash Memo / Receipt
            </p>
            <h1 className="text-2xl font-black text-slate-950 break-words">
              {receipt.sn || 'My Kirana Store'}
            </h1>
            {receipt.sa && (
              <p className="text-[18px] text-slate-700 break-words">{receipt.sa}</p>
            )}
            {receipt.sp && (
              <p className="text-[18px] font-semibold text-slate-800">📞 {receipt.sp}</p>
            )}
            {receipt.sg && (
              <p className="text-[18px] font-bold text-slate-900">GSTIN: {receipt.sg}</p>
            )}
          </header>

          <div className="grid grid-cols-1 gap-1 text-[18px] text-slate-800 border-b border-slate-200 pb-3">
            <div className="flex justify-between gap-2">
              <span className="font-bold">Bill No:</span>
              <span className="font-mono">{receipt.bn || '-'}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="font-bold">Date:</span>
              <span>{formatDateTime(receipt.dt)}</span>
            </div>
            {receipt.cn && (
              <div className="flex justify-between gap-2">
                <span className="font-bold">Customer:</span>
                <span className="font-bold text-slate-950">{receipt.cn}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="font-bold">Payment:</span>
              <span className="font-extrabold">{paymentLabel}</span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b-2 border-slate-900 text-[18px] font-black text-slate-900">
                  <th className="py-2 pr-2">Item</th>
                  <th className="py-2 px-1 text-right">Qty</th>
                  <th className="py-2 px-1 text-right">Rate</th>
                  <th className="py-2 pl-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-[18px]">
                {items.map((it, idx) => (
                  <tr key={`${it.e}-${idx}`}>
                    <td className="py-2 pr-2 align-top">
                      <div className="font-bold text-slate-950">{it.e}</div>
                      {it.l && it.l !== it.e && (
                        <div className="text-[16px] text-slate-700">{it.l}</div>
                      )}
                    </td>
                    <td className="py-2 px-1 text-right align-top whitespace-nowrap">
                      {it.q} {it.u}
                    </td>
                    <td className="py-2 px-1 text-right align-top whitespace-nowrap">
                      ₹{formatMoney(it.p)}
                    </td>
                    <td className="py-2 pl-2 text-right align-top font-bold whitespace-nowrap">
                      ₹{formatMoney(it.t)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-slate-950 text-white rounded-xl p-4 flex items-center justify-between print:bg-white print:text-black print:border-2 print:border-black">
            <span className="text-[22px] font-bold">Total</span>
            <span className="text-3xl font-black text-amber-300 print:text-black">
              ₹ {formatMoney(receipt.tot)}
            </span>
          </div>

          {buyAgain.length > 0 && (
            <section className="bg-amber-50 border-2 border-amber-400 rounded-xl p-3 space-y-2">
              <h2 className="text-[18px] font-black text-slate-950">🛒 Buy again</h2>
              <div className="flex flex-wrap gap-2">
                {buyAgain.map((name, idx) => (
                  <span
                    key={`${name}-${idx}`}
                    className="px-3 py-1 rounded-lg bg-white border border-slate-900 text-[18px] font-bold text-slate-950"
                  >
                    {name}
                  </span>
                ))}
              </div>
            </section>
          )}

          <p className="text-center text-[18px] font-bold text-slate-800 pt-2 border-t border-dashed border-slate-300">
            धन्यवाद! फिर पधारें 🙏 Thank you!
          </p>
        </article>

        <div className="no-print grid grid-cols-1 gap-3">
          <button
            type="button"
            onClick={() => window.print()}
            className="w-full min-h-[64px] px-5 py-3 rounded-2xl bg-slate-950 text-amber-300 font-extrabold text-[20px] cursor-pointer"
          >
            🖨 Download / Print PDF
          </button>

          <button
            type="button"
            onClick={handleShare}
            className="w-full min-h-[64px] px-5 py-3 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-[20px] cursor-pointer"
          >
            📤 Share
          </button>

          {copiedMsg && (
            <p className="text-center text-[20px] font-bold text-emerald-800">
              ✓ {copiedMsg}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
