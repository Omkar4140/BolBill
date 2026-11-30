/**
 * ItemCard.jsx — displays one billed item (emoji, name, qty, price, remove).
 */
import { getStrings } from '../i18n.js';

function getDisplayName(item, lang) {
  if (lang === 'mr' && item.marathi) return item.marathi;
  if (lang === 'hi' && item.hindi) return item.hindi;
  return item.name; // English / Hinglish
}

export default function ItemCard({ item, lang, onRemove }) {
  const t = getStrings(lang);

  return (
    <div className="bg-white border-2 border-slate-900 rounded-2xl p-4 flex items-center gap-3">
      <span className="text-4xl shrink-0" aria-hidden="true">
        {item.emoji}
      </span>

      <div className="flex-1 min-w-0">
        <p className="text-[20px] font-bold text-slate-950 leading-tight truncate">
          {getDisplayName(item, lang)}
        </p>
        <p className="text-[20px] font-semibold text-slate-700">
          {item.qty} {item.unit} × ₹{item.price}
        </p>
        <p className="text-[22px] font-extrabold text-emerald-800">
          ₹ {item.subtotal.toFixed(2).replace(/\.00$/, '')}
        </p>
      </div>

      <button
        type="button"
        onClick={() => onRemove(item.id)}
        aria-label={`${t.billing.removeBtn} ${getDisplayName(item, lang)}`}
        className="min-h-[64px] min-w-[64px] rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-[22px] shrink-0 cursor-pointer flex items-center justify-center"
      >
        ✕
      </button>
    </div>
  );
}
