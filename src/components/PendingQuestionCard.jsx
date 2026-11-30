/**
 * PendingQuestionCard.jsx — renders active dialog prompts with large touch targets.
 */
import { Q } from '../logic/dialog.js';

function getItemLabel(item, lang) {
  if (lang === 'mr') return item.marathi;
  if (lang === 'hi') return item.hindi;
  return item.english;
}

const YES_NO_TYPES = new Set([
  Q.BIG_NUMBER,
  Q.RESTOCK_CONFIRM,
  Q.ASK_WHATSAPP,
  Q.UNKNOWN_CONFIRM,
]);

export default function PendingQuestionCard({ pendingQuestion, lang, onAnswer }) {
  if (!pendingQuestion) return null;

  const { questionType, question, candidates = [] } = pendingQuestion;
  const isChoice = questionType === Q.AMBIGUOUS || questionType === Q.LOW_CONF;
  const isYesNo = YES_NO_TYPES.has(questionType);
  const isCustomer = questionType === Q.ASK_CUSTOMER;

  return (
    <div
      role="region"
      aria-live="polite"
      className="bg-amber-50 border-3 border-amber-600 rounded-2xl p-4 space-y-3 shadow-sm"
    >
      <p className="text-[22px] font-black text-slate-950">
        💬 {question}
      </p>

      {isChoice && candidates.length > 0 && (
        <div className="space-y-2">
          {candidates.map((cand, idx) => (
            <button
              key={cand.item.id}
              type="button"
              onClick={() => onAnswer(String(idx + 1))}
              className="w-full min-h-[68px] px-4 py-3 rounded-xl bg-white hover:bg-amber-100 border-2 border-slate-900 flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-slate-950 text-amber-300 font-black text-[20px] shrink-0">
                  {idx + 1}
                </span>
                <span className="text-3xl shrink-0" aria-hidden="true">
                  {cand.item.emoji}
                </span>
                <span className="text-[20px] font-bold text-slate-950 truncate">
                  {getItemLabel(cand.item, lang)}
                </span>
              </span>
              <span className="text-[20px] font-extrabold text-emerald-800 shrink-0">
                {cand.item.price == null ? '?' : `₹${cand.item.price}`}
              </span>
            </button>
          ))}
        </div>
      )}

      {isYesNo && (
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onAnswer('haan')}
            className="min-h-[64px] px-4 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-[20px] cursor-pointer"
          >
            ✓ {lang === 'mr' ? 'हो' : lang === 'hi' ? 'हाँ' : 'Haan'}
          </button>
          <button
            type="button"
            onClick={() => onAnswer('nahi')}
            className="min-h-[64px] px-4 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-[20px] cursor-pointer"
          >
            ✕ {lang === 'mr' ? 'नाही' : lang === 'hi' ? 'नहीं' : 'Nahi'}
          </button>
        </div>
      )}

      {isCustomer && (
        <div className="space-y-2">
          <p className="text-[20px] text-slate-800 font-medium">
            {lang === 'mr'
              ? 'ग्राहकाचे नाव, 10 अंकी नंबर बोला/लिहा किंवा रोख निवडा:'
              : lang === 'hi'
                ? 'ग्राहक का नाम, 10 अंकों का नंबर बोलें/लिखें या नकद चुनें:'
                : 'Customer ka naam, 10-digit number bolein/likhein ya Cash chunein:'}
          </p>
          <button
            type="button"
            onClick={() => onAnswer('cash')}
            className="w-full min-h-[64px] px-4 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-[20px] cursor-pointer"
          >
            💵 {lang === 'mr' ? 'रोख (Cash)' : lang === 'hi' ? 'नकद (Cash)' : 'Cash'}
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={() => onAnswer('cancel')}
        className="w-full min-h-[64px] px-4 py-3 rounded-xl bg-white hover:bg-slate-100 text-slate-900 border-2 border-slate-700 font-bold text-[20px] cursor-pointer"
      >
        ✕ {lang === 'mr' ? 'रद्द करा' : lang === 'hi' ? 'रद्द करें' : 'Cancel'}
      </button>
    </div>
  );
}
