/**
 * TapGrid.jsx — large tap-grid fallback shown after 2 failed voice recognitions.
 */
import { CATALOGUE } from '../data/catalogue.js';

function getItemLabel(item, lang) {
  if (lang === 'mr') return item.marathi;
  if (lang === 'hi') return item.hindi;
  return item.english;
}

export default function TapGrid({ lang, onSelect, onClose }) {
  const quickItems = CATALOGUE.slice(0, 12);

  return (
    <div className="bg-white border-3 border-slate-950 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[20px] font-black text-slate-950">
          👆 {lang === 'mr' ? 'सामान टॅप करा' : lang === 'hi' ? 'सामान टैप करें' : 'Item tap karein'}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[64px] px-4 rounded-xl bg-slate-200 text-slate-950 font-bold text-[20px] cursor-pointer"
        >
          ✕
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {quickItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item)}
            className="min-h-[76px] p-3 rounded-xl bg-slate-50 hover:bg-amber-100 border-2 border-slate-900 flex flex-col items-start justify-between text-left cursor-pointer"
          >
            <span className="flex items-center gap-2 w-full">
              <span className="text-2xl shrink-0" aria-hidden="true">{item.emoji}</span>
              <span className="text-[20px] font-bold text-slate-950 truncate">
                {getItemLabel(item, lang)}
              </span>
            </span>
            <span className="text-[20px] font-extrabold text-emerald-800">
              ₹{item.price}/{item.unit}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
