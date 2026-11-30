/**
 * PendingQuestionCard.jsx — renders active dialog prompts with large touch targets.
 * Displays on-screen text in the user's chosen language while spoken replies use Devanagari.
 */
import { useState } from 'react';
import { Q, formatPhoneGroup5 } from '../logic/dialog.js';
import { MicSvg } from './HoldToTalkButton.jsx';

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
  Q.CONFIRM_CUSTOMER_CHECK,
  Q.ASK_SEND_BILL,
  Q.CONFIRM_PHONE,
  Q.PAYMENT_CONFIRM,
]);

function getLocalizedPrompt(pq, lang) {
  const { questionType, question, paymentMode, matchedCustomer, phone } = pq;
  if (questionType === Q.CONFIRM_PAYMENT) {
    if (lang === 'mr') return 'बिल तयार झाले. रोख की उधार?';
    if (lang === 'hi') return 'बिल बन गया। नकद या उधार?';
    return 'Bill ban gaya. Cash ya Udhaar?';
  }
  if (questionType === Q.CONFIRM_CUSTOMER) {
    if (paymentMode === 'cash') {
      if (lang === 'mr') return 'ग्राहकाचे नाव? (नको असल्यास सोडा)';
      if (lang === 'hi') return 'ग्राहक का नाम? (नहीं चाहिए तो छोड़ दो बोलें)';
      return 'Customer ka naam? (Nahi chahiye toh Skip karein)';
    }
    if (lang === 'mr') return 'कोणाच्या नावावर लिहू?';
    if (lang === 'hi') return 'किसके नाम पर लिखें?';
    return 'Kiske naam par likhein?';
  }
  if (questionType === Q.CONFIRM_CUSTOMER_CHECK) {
    if (lang === 'mr') return `${matchedCustomer} यांच्या नावावर लिहू का?`;
    if (lang === 'hi') return `${matchedCustomer} के नाम पर लिखें?`;
    return `${matchedCustomer} ke naam par likhein?`;
  }
  if (questionType === Q.ASK_SEND_BILL) {
    if (lang === 'mr') return 'बिल पाठवायचे का?';
    if (lang === 'hi') return 'बिल भेजना है?';
    return 'Bill bhejna hai?';
  }
  if (questionType === Q.ASK_PHONE) {
    if (lang === 'mr') return 'ग्राहकाचा 10 अंकी नंबर बोला किंवा लिहा:';
    if (lang === 'hi') return 'ग्राहक का 10 अंकों का नंबर बोलें या लिखें:';
    return 'Customer ka 10-digit number bolein ya type karein:';
  }
  if (questionType === Q.CONFIRM_PHONE) {
    const grouped = formatPhoneGroup5(phone);
    if (lang === 'mr') return `${grouped} — बरोबर आहे का?`;
    if (lang === 'hi') return `${grouped} — सही है?`;
    return `${grouped} — sahi hai?`;
  }
  if (questionType === Q.ASK_WHATSAPP) {
    if (lang === 'mr') return 'ग्राहकाला विचारा: बिल पाठवण्याची परवानगी आहे का?';
    if (lang === 'hi') return 'ग्राहक से पूछें: बिल भेजने की इजाज़त है?';
    return 'Customer se poochhein: Bill bhejne ki ijazat hai?';
  }
  return question;
}

export default function PendingQuestionCard({ pendingQuestion, lang, isListening = false, onAnswer }) {
  const [phoneInput, setPhoneInput] = useState('');
  const [nameInput, setNameInput] = useState('');

  if (!pendingQuestion) return null;

  const {
    questionType,
    candidates = [],
    paymentMode,
    knownCustomers = [],
    handsFree = false,
  } = pendingQuestion;

  const isChoice = questionType === Q.AMBIGUOUS || questionType === Q.LOW_CONF;
  const isYesNo = YES_NO_TYPES.has(questionType);
  const isPayment = questionType === Q.CONFIRM_PAYMENT;
  const isCustomer = questionType === Q.CONFIRM_CUSTOMER;
  const isPhone = questionType === Q.ASK_PHONE;
  const promptText = getLocalizedPrompt(pendingQuestion, lang);

  function submitPhone(e) {
    e.preventDefault();
    const val = phoneInput.trim();
    if (!val) return;
    setPhoneInput('');
    onAnswer(val);
  }

  function submitName(e) {
    e.preventDefault();
    const val = nameInput.trim();
    if (!val) return;
    setNameInput('');
    onAnswer(val);
  }

  return (
    <div
      role="region"
      aria-live="polite"
      className="bg-amber-50 border-3 border-amber-600 rounded-2xl p-4 space-y-3 shadow-sm"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[22px] font-black text-slate-950">
          💬 {promptText}
        </p>
        {handsFree && (
          <button
            type="button"
            onClick={() => onAnswer('dobara boliye')}
            className="min-h-[48px] px-3 py-1 rounded-xl bg-white border-2 border-slate-900 font-bold text-[18px] text-slate-950 shrink-0 cursor-pointer"
          >
            🔁 {lang === 'mr' ? 'पुन्हा' : lang === 'hi' ? 'दोबारा' : 'Repeat'}
          </button>
        )}
      </div>

      {handsFree && isListening && (
        <div className="bg-red-600 text-white rounded-xl px-4 py-2 font-extrabold text-[20px] animate-pulse flex items-center justify-center gap-2">
          <MicSvg className="w-6 h-6 text-white shrink-0" />
          <span>{lang === 'mr' ? 'ऐकत आहे... बोला किंवा खाली दाबा' : lang === 'hi' ? 'सुन रहा हूँ... बोलें या नीचे दबाएं' : 'Sun raha hoon... bolein ya tap karein'}</span>
        </div>
      )}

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

      {isPayment && (
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onAnswer('cash')}
            className="min-h-[68px] px-4 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-[22px] cursor-pointer"
          >
            💵 {lang === 'mr' ? 'रोख (Cash)' : lang === 'hi' ? 'नकद (Cash)' : 'Cash'}
          </button>
          <button
            type="button"
            onClick={() => onAnswer('udhaar')}
            className="min-h-[68px] px-4 py-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 border-2 border-slate-950 font-extrabold text-[22px] cursor-pointer"
          >
            📒 {lang === 'mr' ? 'उधार' : lang === 'hi' ? 'उधार' : 'Udhaar'}
          </button>
        </div>
      )}

      {isCustomer && (
        <div className="space-y-2">
          <form onSubmit={submitName} className="flex gap-2">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder={lang === 'mr' ? 'ग्राहकाचे नाव...' : lang === 'hi' ? 'ग्राहक का नाम...' : 'Customer naam...'}
              className="flex-1 min-h-[64px] px-4 py-3 rounded-xl bg-white text-slate-950 border-2 border-slate-900 text-[20px] font-semibold"
            />
            <button
              type="submit"
              className="min-h-[64px] px-5 rounded-xl bg-slate-950 text-amber-300 font-black text-[22px] cursor-pointer"
            >
              →
            </button>
          </form>

          {knownCustomers.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {knownCustomers.slice(0, 6).map((cust) => (
                <button
                  key={cust}
                  type="button"
                  onClick={() => onAnswer(cust)}
                  className="min-h-[64px] px-4 py-2 rounded-xl bg-white hover:bg-amber-100 border-2 border-slate-900 font-bold text-[20px] text-slate-950 cursor-pointer"
                >
                  👤 {cust}
                </button>
              ))}
            </div>
          )}

          {paymentMode === 'cash' && (
            <button
              type="button"
              onClick={() => onAnswer('chhod do')}
              className="w-full min-h-[64px] px-4 py-3 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-950 border-2 border-slate-900 font-extrabold text-[20px] cursor-pointer"
            >
              ⏭ {lang === 'mr' ? 'सोडा (Skip)' : lang === 'hi' ? 'छोड़ दो (Skip)' : 'Chhod do (Skip)'}
            </button>
          )}
        </div>
      )}

      {isPhone && (
        <div className="space-y-2">
          <form onSubmit={submitPhone} className="flex gap-2">
            <input
              type="tel"
              inputMode="numeric"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="98765 43210"
              className="flex-1 min-h-[64px] px-4 py-3 rounded-xl bg-white text-slate-950 border-2 border-slate-900 text-[22px] font-bold"
            />
            <button
              type="submit"
              className="min-h-[64px] px-5 rounded-xl bg-emerald-700 text-white font-black text-[22px] cursor-pointer"
            >
              →
            </button>
          </form>
          <button
            type="button"
            onClick={() => onAnswer('nahi')}
            className="w-full min-h-[64px] px-4 py-3 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-950 border-2 border-slate-900 font-extrabold text-[20px] cursor-pointer"
          >
            ⏭ {lang === 'mr' ? 'सोडा (Skip)' : lang === 'hi' ? 'नहीं भेजना (Skip)' : 'Skip'}
          </button>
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

      <button
        type="button"
        onClick={() => onAnswer(handsFree ? 'rehne do' : 'cancel')}
        className="w-full min-h-[64px] px-4 py-3 rounded-xl bg-white hover:bg-slate-100 text-slate-900 border-2 border-slate-700 font-bold text-[20px] cursor-pointer"
      >
        ✕ {lang === 'mr' ? 'रद्द करा' : lang === 'hi' ? 'रहने दो / रद्द करें' : 'Rehne do / Cancel'}
      </button>
    </div>
  );
}
