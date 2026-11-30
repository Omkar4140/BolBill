/**
 * dialog.js — pending-question state machine for BolBill (no browser APIs).
 *
 * Supports:
 * - AMBIGUOUS: "Kaun sa tel?" with candidate cards + preference memory
 * - LOW_CONF: top 3 matches as cards ("Parle-G ya Parle Monaco?")
 * - BIG_NUMBER: qty > 20 or total > Rs 1000 requires "haan"
 * - UNKNOWN_NAME / UNKNOWN_PRICE / UNKNOWN_CONFIRM: add unknown item
 * - Post-confirm hands-free flow:
 *     CONFIRM_PAYMENT -> CONFIRM_CUSTOMER -> CONFIRM_CUSTOMER_CHECK
 *     -> ASK_SEND_BILL -> ASK_PHONE -> CONFIRM_PHONE -> ASK_WHATSAPP
 * - RESTOCK_CONFIRM: confirm stock addition ("Sahi hai?" -> "haan")
 * - MISSING_PRICE: ask price for item marked "price needed" at first sale
 * - failureCount: tap-grid fallback after 2 failures
 */

import Fuse from 'fuse.js';
import { normalizeText, toPhoneticKey } from './normalize.js';
import { parseNumberWord } from './numbers.js';
import { findItem } from './matcher.js';
import { spokenTotal } from './spokenTotal.js';

export const Q = {
  AMBIGUOUS: 'ambiguous',
  LOW_CONF: 'low_conf',
  BIG_NUMBER: 'big_number',
  UNKNOWN_NAME: 'unknown_name',
  UNKNOWN_PRICE: 'unknown_price',
  UNKNOWN_CONFIRM: 'unknown_confirm',
  // Post-confirm hands-free states
  CONFIRM_PAYMENT: 'confirm_payment',
  CONFIRM_CUSTOMER: 'confirm_customer',
  CONFIRM_CUSTOMER_CHECK: 'confirm_customer_check',
  ASK_SEND_BILL: 'ask_send_bill',
  ASK_PHONE: 'ask_phone',
  CONFIRM_PHONE: 'confirm_phone',
  ASK_WHATSAPP: 'ask_whatsapp',
  // Other pending states
  RESTOCK_CONFIRM: 'restock_confirm',
  MISSING_PRICE: 'missing_price',
  PAYMENT_CONFIRM: 'payment_confirm',
};

export const POST_CONFIRM_STATES = new Set([
  Q.CONFIRM_PAYMENT,
  Q.CONFIRM_CUSTOMER,
  Q.CONFIRM_CUSTOMER_CHECK,
  Q.ASK_SEND_BILL,
  Q.ASK_PHONE,
  Q.CONFIRM_PHONE,
  Q.ASK_WHATSAPP,
]);

const YES_WORDS = new Set([
  'haan', 'ha', 'han', 'yes', 'ho', 'hoy', 'barobar', 'pakka', 'theek', 'sahi', 'sahi hai',
  'हाँ', 'हां', 'हो', 'होय', 'बरोबर', 'पक्का', 'ठीक', 'सही', 'सही है',
]);
const NO_WORDS = new Set([
  'nahi', 'nahin', 'na', 'no', 'nope', 'mat bhejo', 'nahi bhejna',
  'नहीं', 'नही', 'ना', 'नाही', 'नको', 'मत भेजो',
]);
const CANCEL_WORDS = new Set([
  'cancel', 'band karo', 'rehne do', 'rehnede', 'jane do', 'chhodo',
  'रद्द', 'बंद करो', 'रहने दो', 'जाने दो', 'राहू द्या', 'रद्द करा',
]);
const SKIP_WORDS = new Set([
  'chhod do', 'chhodo', 'skip', 'nahi chahiye', 'mat likho', 'khali', 'koi nahi',
  'छोड़ दो', 'छोडो', 'नहीं चाहिए', 'मत लिखो', 'सोडा', 'नाही पाहिजे',
]);
const REPEAT_WORDS = new Set([
  'dobara boliye', 'dobara bolo', 'dobara', 'phir se', 'phir se boliye', 'repeat',
  'दोबारा बोलिए', 'दोबारा बोलो', 'दोबारा', 'फिर से', 'फिर से बोलिए', 'पुन्हा बोला', 'परत सांगा',
]);
const CASH_WORDS = new Set([
  'cash', 'nakad', 'nagad', 'rokh', 'नकद', 'रोख', 'कैश', 'कॅश',
]);
const UDHAAR_WORDS = new Set([
  'udhaar', 'udhar', 'khata', 'baaki', 'उधार', 'खाता', 'बाकी',
]);

function matchesPhrase(norm, set) {
  if (set.has(norm)) return true;
  for (const w of set) {
    const nw = normalizeText(w);
    if (norm === nw) return true;
  }
  return false;
}

function containsPhrase(norm, set) {
  if (matchesPhrase(norm, set)) return true;
  for (const w of set) {
    const nw = normalizeText(w);
    if (nw && norm.includes(nw)) return true;
  }
  return false;
}

function isYes(norm) {
  return matchesPhrase(norm, YES_WORDS);
}
function isNo(norm) {
  return matchesPhrase(norm, NO_WORDS);
}
function isCancel(norm) {
  return containsPhrase(norm, CANCEL_WORDS);
}
function isSkip(norm) {
  return containsPhrase(norm, SKIP_WORDS);
}
function isRepeat(norm) {
  return containsPhrase(norm, REPEAT_WORDS);
}
function isCash(norm) {
  return containsPhrase(norm, CASH_WORDS);
}
function isUdhaar(norm) {
  return containsPhrase(norm, UDHAAR_WORDS);
}

// ── Digit-word parser for spoken 10-digit Indian phone numbers ───────────────

const DIGIT_WORD_MAP = new Map([
  ['0', '0'], ['shunya', '0'], ['sunya', '0'], ['zero', '0'], ['o', '0'], ['sifar', '0'],
  ['शून्य', '0'], ['शुन्‍य', '0'], ['जीरो', '0'], ['ज़िरो', '0'], ['सिफर', '0'], ['झिरो', '0'],
  ['1', '1'], ['ek', '1'], ['one', '1'], ['एक', '1'],
  ['2', '2'], ['do', '2'], ['don', '2'], ['two', '2'], ['दो', '2'], ['दोन', '2'],
  ['3', '3'], ['teen', '3'], ['tin', '3'], ['three', '3'], ['तीन', '3'],
  ['4', '4'], ['chaar', '4'], ['char', '4'], ['four', '4'], ['चार', '4'],
  ['5', '5'], ['paanch', '5'], ['panch', '5'], ['paach', '5'], ['five', '5'],
  ['पाँच', '5'], ['पांच', '5'], ['पाच', '5'],
  ['6', '6'], ['chhe', '6'], ['che', '6'], ['chhah', '6'], ['saha', '6'], ['six', '6'],
  ['छह', '6'], ['छे', '6'], ['छः', '6'], ['छ', '6'], ['सहा', '6'],
  ['7', '7'], ['saat', '7'], ['sat', '7'], ['seven', '7'], ['सात', '7'],
  ['8', '8'], ['aath', '8'], ['ath', '8'], ['eight', '8'], ['आठ', '8'],
  ['9', '9'], ['nau', '9'], ['nav', '9'], ['nine', '9'], ['नौ', '9'], ['नऊ', '9'],
]);

const DOUBLE_WORDS = new Set(['double', 'डबल']);
const TRIPLE_WORDS = new Set(['triple', 'ट्रिपल']);

/**
 * Extract digit sequence from typed or spoken Roman/Devanagari digit words.
 * Returns { phone: string|null, digits: string }.
 */
export function parsePhoneDigits(text) {
  const norm = normalizeText(text);
  if (!norm) return { phone: null, digits: '' };

  const tokens = norm.split(/\s+/).filter(Boolean);
  let digits = '';
  let repeatNext = 1;

  for (const tok of tokens) {
    if (DOUBLE_WORDS.has(tok)) {
      repeatNext = 2;
      continue;
    }
    if (TRIPLE_WORDS.has(tok)) {
      repeatNext = 3;
      continue;
    }

    if (DIGIT_WORD_MAP.has(tok)) {
      digits += DIGIT_WORD_MAP.get(tok).repeat(repeatNext);
      repeatNext = 1;
      continue;
    }

    // Pure digits chunk like "98765" or "43210"
    if (/^\d+$/.test(tok)) {
      digits += tok;
      repeatNext = 1;
      continue;
    }

    // Mixed digits in token (e.g., "+91-9876543210")
    const onlyDigits = tok.replace(/\D/g, '');
    if (onlyDigits) {
      digits += onlyDigits;
      repeatNext = 1;
      continue;
    }

    // Phonetic fallback for minor transliteration variations
    const key = toPhoneticKey(tok);
    if (DIGIT_WORD_MAP.has(key)) {
      digits += DIGIT_WORD_MAP.get(key).repeat(repeatNext);
      repeatNext = 1;
    }
  }

  // Strip country code 91 or leading 0 when 11-12 digits
  let normalized = digits;
  if (normalized.length === 12 && normalized.startsWith('91') && /^[6-9]/.test(normalized.slice(2))) {
    normalized = normalized.slice(2);
  } else if (normalized.length === 11 && normalized.startsWith('0') && /^[6-9]/.test(normalized.slice(1))) {
    normalized = normalized.slice(1);
  }

  const phone = normalized.length === 10 ? normalized : null;
  return { phone, digits: normalized };
}

export function formatPhoneGroup5(phone) {
  if (!phone || phone.length !== 10) return phone || '';
  return `${phone.slice(0, 5)} ${phone.slice(5)}`;
}

// ── Preference memory ────────────────────────────────────────────────────────

const preferenceStore = new Map();

function recordPreference(itemId) {
  preferenceStore.set(itemId, (preferenceStore.get(itemId) ?? 0) + 1);
}

export function getPreference(itemId) {
  return preferenceStore.get(itemId) ?? 0;
}

export function seedPreferences(prefRecord = {}) {
  for (const [id, count] of Object.entries(prefRecord)) {
    if (typeof count === 'number' && count > 0) {
      preferenceStore.set(id, Math.max(preferenceStore.get(id) ?? 0, count));
    }
  }
}

export function sortByPreference(candidates) {
  return [...candidates].sort((a, b) => getPreference(b.item.id) - getPreference(a.item.id));
}

// ── State construction & prompts ─────────────────────────────────────────────

export function createDialog() {
  return {
    pending: null,
    candidates: [],
    qty: 1,
    unit: null,
    failureCount: 0,
    unknownRaw: null,
    unknownName: null,
    unknownPrice: null,
    billSnapshot: null,
    spokenBill: null,
    saleSnapshot: null,
    paymentMode: null,
    customer: null,
    matchedCustomer: null,
    knownCustomers: [],
    phone: null,
    restockData: null,
    missingPriceItem: null,
    paymentConfirmData: null,
    lastQuestion: '',
  };
}

export function askAmbiguous(state, candidates, qty, unit) {
  const sorted = sortByPreference(candidates);
  const names = sorted.slice(0, 3).map((c) => c.item.hindi).join(' या ');
  const question = `कौन सा — ${names}?`;
  return {
    state: { ...state, pending: Q.AMBIGUOUS, candidates: sorted, qty, unit, lastQuestion: question },
    response: {
      questionType: Q.AMBIGUOUS,
      question,
      candidates: sorted.slice(0, 3),
    },
  };
}

export function askLowConf(state, candidates, qty, unit) {
  const sorted = sortByPreference(candidates);
  const names = sorted.slice(0, 3).map((c) => c.item.hindi).join(' या ');
  const question = `${names}?`;
  return {
    state: { ...state, pending: Q.LOW_CONF, candidates: sorted, qty, unit, lastQuestion: question },
    response: {
      questionType: Q.LOW_CONF,
      question,
      candidates: sorted.slice(0, 3),
    },
  };
}

export function askBigNumber(state, bill, spokenText) {
  const question = `${spokenText} — पक्का?`;
  return {
    state: { ...state, pending: Q.BIG_NUMBER, billSnapshot: bill, spokenBill: spokenText, lastQuestion: question },
    response: {
      questionType: Q.BIG_NUMBER,
      question,
      candidates: [],
    },
  };
}

export function askUnknownItem(state, rawText, qty = 1, unit = 'piece') {
  const question = 'यह सामान नहीं मिला। नाम बताइए।';
  return {
    state: {
      ...state,
      pending: Q.UNKNOWN_NAME,
      unknownRaw: rawText,
      unknownName: null,
      unknownPrice: null,
      qty,
      unit,
      lastQuestion: question,
    },
    response: {
      questionType: Q.UNKNOWN_NAME,
      question,
      candidates: [],
    },
  };
}

/**
 * Start post-confirm hands-free flow right after bill is saved & stock reduced.
 * Says: "बिल बन गया। कुल X रुपये। कैश या उधार?"
 */
export function askPostConfirmPayment(state, sale, knownCustomers = []) {
  const totalWords = spokenTotal(sale?.total ?? 0);
  const question = `बिल बन गया। कुल ${totalWords}। कैश या उधार?`;
  return {
    state: {
      ...state,
      pending: Q.CONFIRM_PAYMENT,
      saleSnapshot: sale,
      paymentMode: null,
      customer: null,
      matchedCustomer: null,
      knownCustomers: Array.isArray(knownCustomers) ? knownCustomers : [],
      phone: null,
      lastQuestion: question,
    },
    response: {
      questionType: Q.CONFIRM_PAYMENT,
      question,
      candidates: [],
      handsFree: true,
    },
  };
}

export function askRestockConfirm(state, item, qty, currentStock) {
  const newStock = Math.round((currentStock + qty) * 100) / 100;
  const question = `${item.hindi}, ${qty} ${item.unit} जोड़ें। अभी स्टॉक ${newStock}। सही है?`;
  return {
    state: {
      ...state,
      pending: Q.RESTOCK_CONFIRM,
      restockData: { item, qty, newStock },
      lastQuestion: question,
    },
    response: {
      questionType: Q.RESTOCK_CONFIRM,
      question,
      candidates: [],
    },
  };
}

export function askMissingPrice(state, item, qty = 1, unit = null) {
  const question = `${item.hindi} का भाव डालिए। कितने रुपये?`;
  return {
    state: {
      ...state,
      pending: Q.MISSING_PRICE,
      missingPriceItem: item,
      qty,
      unit: unit ?? item.unit,
      lastQuestion: question,
    },
    response: {
      questionType: Q.MISSING_PRICE,
      question,
      candidates: [],
    },
  };
}

export function askPaymentConfirm(state, customer, amount, currentDue = 0) {
  const remaining = Math.max(0, Math.round((currentDue - amount) * 100) / 100);
  const question = `${customer} से ${amount} रुपये मिले। बाकी ${remaining}। सही है?`;
  return {
    state: {
      ...state,
      pending: Q.PAYMENT_CONFIRM,
      paymentConfirmData: { customer, amount, currentDue, remaining },
      lastQuestion: question,
    },
    response: {
      questionType: Q.PAYMENT_CONFIRM,
      question,
      candidates: [],
      paymentConfirmData: { customer, amount, currentDue, remaining },
    },
  };
}

export function recordFailure(state) {
  const count = state.failureCount + 1;
  return {
    state: { ...state, failureCount: count },
    showTapGrid: count >= 2,
  };
}

export function resetFailureCount(state) {
  return { ...state, failureCount: 0 };
}

// ── Helpers for customer extraction & fuzzy matching ─────────────────────────

function extractCustomerName(norm, rawText) {
  const suffixes = [
    /\s+ke naam pe likho.*$/i,
    /\s+ke naam likho.*$/i,
    /\s+ke naam.*$/i,
    /\s+naam pe.*$/i,
    /\s+udhaar.*$/i,
    /\s+के नाम पे लिखो.*$/i,
    /\s+के नाम.*$/i,
    /\s+नाम पे.*$/i,
    /\s+नावावर.*$/i,
  ];
  let cleaned = (rawText || '').trim();
  for (const re of suffixes) {
    cleaned = cleaned.replace(re, '').trim();
  }
  if (!cleaned) cleaned = norm;
  return cleaned;
}

export function matchExistingCustomer(query, knownCustomers) {
  if (!query || !Array.isArray(knownCustomers) || knownCustomers.length === 0) {
    return null;
  }

  const qNorm = normalizeText(query);
  const qKey = toPhoneticKey(query);
  if (!qNorm) return null;

  const entries = knownCustomers.map((name) => ({
    name,
    norm: normalizeText(name),
    key: toPhoneticKey(name),
  }));

  // Exact normalized or phonetic match first
  const exact = entries.find((e) => e.norm === qNorm || (qKey && e.key === qKey));
  if (exact) return exact.name;

  // Fuse fuzzy search across both script norm and phonetic key
  const fuse = new Fuse(entries, {
    keys: ['norm', 'key'],
    threshold: 0.4,
    includeScore: true,
    ignoreLocation: true,
  });

  const hits = fuse.search(qKey || qNorm);
  if (hits.length > 0 && hits[0].score <= 0.4) {
    return hits[0].item.name;
  }

  return null;
}

function transitionToState(state, pending, question, extra = {}) {
  const nextState = {
    ...state,
    ...extra,
    pending,
    lastQuestion: question,
  };
  return {
    handled: true,
    action: extra.action ?? null,
    payload: extra.payload ?? null,
    spokenReply: question,
    clearPending: false,
    _nextState: nextState,
  };
}

// ── Main resolver ────────────────────────────────────────────────────────────

export function resolveDialog(state, text) {
  const norm = normalizeText(text);

  if (!state.pending) {
    return { handled: false, action: null, payload: null, spokenReply: '', clearPending: false };
  }

  // Repeat current question ("dobara boliye")
  if (isRepeat(norm)) {
    return {
      handled: true,
      action: 'repeat',
      payload: null,
      spokenReply: state.lastQuestion || '',
      clearPending: false,
    };
  }

  // Cancel / "rehne do"
  if (isCancel(norm)) {
    if (POST_CONFIRM_STATES.has(state.pending)) {
      return {
        handled: true,
        action: 'cancel_post_confirm',
        payload: state.saleSnapshot,
        spokenReply: 'ठीक है। अगला ग्राहक।',
        clearPending: true,
      };
    }
    return {
      handled: true,
      action: 'cancel',
      payload: null,
      spokenReply: 'ठीक है, रद्द किया।',
      clearPending: true,
    };
  }

  if (state.pending === Q.AMBIGUOUS || state.pending === Q.LOW_CONF) {
    return resolveItemChoice(state, norm, text);
  }

  if (state.pending === Q.BIG_NUMBER) {
    if (isYes(norm)) {
      return {
        handled: true,
        action: 'confirm_bill',
        payload: state.billSnapshot,
        spokenReply: 'ठीक है।',
        clearPending: true,
      };
    }
    if (isNo(norm)) {
      return {
        handled: true,
        action: 'cancel',
        payload: null,
        spokenReply: 'ठीक है, रद्द किया।',
        clearPending: true,
      };
    }
    return {
      handled: true,
      action: 'retry',
      payload: null,
      spokenReply: `${state.spokenBill} — पक्का? हाँ या नहीं बोलिए।`,
      clearPending: false,
    };
  }

  // ── Post-confirm Step 1: Cash ya Udhaar? ─────────────────────────────────
  if (state.pending === Q.CONFIRM_PAYMENT) {
    if (isCash(norm)) {
      return transitionToState(
        state,
        Q.CONFIRM_CUSTOMER,
        'ग्राहक का नाम? नहीं चाहिए तो छोड़ दो बोलिए',
        { paymentMode: 'cash', action: 'set_payment_mode', payload: { sale: state.saleSnapshot, paymentMode: 'cash' } }
      );
    }
    if (isUdhaar(norm)) {
      return transitionToState(
        state,
        Q.CONFIRM_CUSTOMER,
        'किसके नाम पर लिखूँ?',
        { paymentMode: 'udhaar', action: 'set_payment_mode', payload: { sale: state.saleSnapshot, paymentMode: 'udhaar' } }
      );
    }
    return {
      handled: true,
      action: 'retry',
      payload: null,
      spokenReply: 'कैश या उधार? कृपया बोलिए।',
      clearPending: false,
    };
  }

  // ── Post-confirm Step 2: Customer name ───────────────────────────────────
  if (state.pending === Q.CONFIRM_CUSTOMER) {
    const isCashMode = state.paymentMode === 'cash';

    if (isCashMode && (isSkip(norm) || isNo(norm))) {
      return transitionToState(
        state,
        Q.ASK_SEND_BILL,
        'बिल भेजना है?',
        { customer: null }
      );
    }

    if (!isCashMode && isSkip(norm)) {
      return {
        handled: true,
        action: 'retry',
        payload: null,
        spokenReply: 'उधार के लिए नाम ज़रूरी है। किसके नाम पर लिखूँ?',
        clearPending: false,
      };
    }

    const rawName = extractCustomerName(norm, text);
    if (!rawName || rawName.length < 1) {
      return {
        handled: true,
        action: 'retry',
        payload: null,
        spokenReply: isCashMode ? 'ग्राहक का नाम? नहीं चाहिए तो छोड़ दो बोलिए' : 'किसके नाम पर लिखूँ?',
        clearPending: false,
      };
    }

    const matched = matchExistingCustomer(rawName, state.knownCustomers);
    if (matched) {
      return transitionToState(
        state,
        Q.CONFIRM_CUSTOMER_CHECK,
        `${matched} के नाम पर लिख दूँ? हाँ?`,
        { matchedCustomer: matched }
      );
    }

    return transitionToState(
      state,
      Q.ASK_SEND_BILL,
      'बिल भेजना है?',
      {
        customer: rawName,
        action: 'save_customer',
        payload: { sale: state.saleSnapshot, paymentMode: state.paymentMode, customer: rawName },
      }
    );
  }

  // ── Post-confirm Step 2b: Fuzzy customer confirmation ────────────────────
  if (state.pending === Q.CONFIRM_CUSTOMER_CHECK) {
    if (isYes(norm)) {
      const confirmedName = state.matchedCustomer;
      return transitionToState(
        state,
        Q.ASK_SEND_BILL,
        'बिल भेजना है?',
        {
          customer: confirmedName,
          matchedCustomer: null,
          action: 'save_customer',
          payload: { sale: state.saleSnapshot, paymentMode: state.paymentMode, customer: confirmedName },
        }
      );
    }
    if (isNo(norm)) {
      const prompt = state.paymentMode === 'cash'
        ? 'ग्राहक का नाम? नहीं चाहिए तो छोड़ दो बोलिए'
        : 'किसके नाम पर लिखूँ?';
      return transitionToState(
        state,
        Q.CONFIRM_CUSTOMER,
        prompt,
        { matchedCustomer: null }
      );
    }
    return {
      handled: true,
      action: 'retry',
      payload: null,
      spokenReply: `${state.matchedCustomer} के नाम पर लिख दूँ? हाँ या नहीं बोलिए।`,
      clearPending: false,
    };
  }

  // ── Post-confirm Step 3: "बिल भेजना है?" ──────────────────────────────────
  if (state.pending === Q.ASK_SEND_BILL) {
    if (isYes(norm)) {
      return transitionToState(state, Q.ASK_PHONE, 'ग्राहक का नंबर बोलिए');
    }
    if (isNo(norm) || isSkip(norm)) {
      return {
        handled: true,
        action: 'finish_post_confirm',
        payload: state.saleSnapshot,
        spokenReply: 'ठीक है। अगला ग्राहक।',
        clearPending: true,
      };
    }
    return {
      handled: true,
      action: 'retry',
      payload: null,
      spokenReply: 'बिल भेजना है? हाँ या नहीं बोलिए।',
      clearPending: false,
    };
  }

  // ── Post-confirm Step 4: "ग्राहक का नंबर बोलिए" ──────────────────────────
  if (state.pending === Q.ASK_PHONE) {
    if (isNo(norm) || isSkip(norm)) {
      return {
        handled: true,
        action: 'finish_post_confirm',
        payload: state.saleSnapshot,
        spokenReply: 'ठीक है। अगला ग्राहक।',
        clearPending: true,
      };
    }

    const { phone, digits } = parsePhoneDigits(text);
    if (phone) {
      const grouped = formatPhoneGroup5(phone);
      return transitionToState(
        state,
        Q.CONFIRM_PHONE,
        `${grouped}, सही है?`,
        { phone }
      );
    }

    const reply = digits.length > 0 && digits.length < 10
      ? `${digits.length} अंक मिले। पूरा 10 अंकों का नंबर बोलिए।`
      : '10 अंकों का सही नंबर बोलिए।';
    return {
      handled: true,
      action: 'retry',
      payload: null,
      spokenReply: reply,
      clearPending: false,
    };
  }

  // ── Post-confirm Step 4b: "98765 43210, सही है?" ─────────────────────────
  if (state.pending === Q.CONFIRM_PHONE) {
    if (isYes(norm)) {
      return transitionToState(
        state,
        Q.ASK_WHATSAPP,
        'ग्राहक से पूछिए: बिल भेजने की इजाज़त है?'
      );
    }
    if (isNo(norm)) {
      return transitionToState(
        state,
        Q.ASK_PHONE,
        'ग्राहक का नंबर बोलिए',
        { phone: null }
      );
    }
    const { phone } = parsePhoneDigits(text);
    if (phone) {
      const grouped = formatPhoneGroup5(phone);
      return transitionToState(
        state,
        Q.CONFIRM_PHONE,
        `${grouped}, सही है?`,
        { phone }
      );
    }
    return {
      handled: true,
      action: 'retry',
      payload: null,
      spokenReply: `${formatPhoneGroup5(state.phone)}, सही है? हाँ या नहीं बोलिए।`,
      clearPending: false,
    };
  }

  // ── Post-confirm Step 5: WhatsApp permission ─────────────────────────────
  if (state.pending === Q.ASK_WHATSAPP) {
    if (isYes(norm)) {
      return {
        handled: true,
        action: 'share_bill',
        payload: { phone: state.phone, sale: state.saleSnapshot, customer: state.customer },
        spokenReply: 'ठीक है। अगला ग्राहक।',
        clearPending: true,
      };
    }
    if (isNo(norm) || isSkip(norm)) {
      return {
        handled: true,
        action: 'finish_post_confirm',
        payload: state.saleSnapshot,
        spokenReply: 'ठीक है। अगला ग्राहक।',
        clearPending: true,
      };
    }
    return {
      handled: true,
      action: 'retry',
      payload: null,
      spokenReply: 'ग्राहक से पूछिए: बिल भेजने की इजाज़त है? हाँ या नहीं बोलिए।',
      clearPending: false,
    };
  }

  if (state.pending === Q.RESTOCK_CONFIRM) {
    if (isYes(norm)) {
      return {
        handled: true,
        action: 'confirm_restock',
        payload: state.restockData,
        spokenReply: 'स्टॉक जुड़ गया।',
        clearPending: true,
      };
    }
    if (isNo(norm)) {
      return {
        handled: true,
        action: 'cancel',
        payload: null,
        spokenReply: 'ठीक है, रद्द किया।',
        clearPending: true,
      };
    }
    return {
      handled: true,
      action: 'retry',
      payload: null,
      spokenReply: 'सही है? हाँ या नहीं बोलिए।',
      clearPending: false,
    };
  }

  if (state.pending === Q.PAYMENT_CONFIRM) {
    if (isYes(norm)) {
      return {
        handled: true,
        action: 'confirm_payment_received',
        payload: state.paymentConfirmData,
        spokenReply: 'जमा हो गया।',
        clearPending: true,
      };
    }
    if (isNo(norm)) {
      return {
        handled: true,
        action: 'cancel',
        payload: null,
        spokenReply: 'ठीक है, रद्द किया।',
        clearPending: true,
      };
    }
    return {
      handled: true,
      action: 'retry',
      payload: null,
      spokenReply: 'सही है? हाँ या नहीं बोलिए।',
      clearPending: false,
    };
  }

  if (state.pending === Q.MISSING_PRICE) {
    if (isNo(norm)) {
      return {
        handled: true,
        action: 'cancel',
        payload: null,
        spokenReply: 'ठीक है, रद्द किया।',
        clearPending: true,
      };
    }
    const priceMatch = norm.match(/\d+(?:\.\d+)?/);
    const price = priceMatch ? parseFloat(priceMatch[0]) : parseNumberWord(norm);
    if (!price || price <= 0) {
      return {
        handled: true,
        action: 'retry',
        payload: null,
        spokenReply: 'भाव साफ़ नहीं आया। कितने रुपये का है?',
        clearPending: false,
      };
    }
    return {
      handled: true,
      action: 'set_missing_price',
      payload: {
        item: state.missingPriceItem,
        qty: state.qty,
        unit: state.unit,
        price,
      },
      spokenReply: `${state.missingPriceItem.hindi}, ₹${price}।`,
      clearPending: true,
    };
  }

  if (state.pending === Q.UNKNOWN_NAME) {
    if (isNo(norm)) {
      return { handled: true, action: 'cancel', payload: null, spokenReply: 'ठीक है।', clearPending: true };
    }
    const name = text.trim();
    const question = `${name} — इसका भाव क्या है?`;
    return {
      handled: true,
      action: null,
      payload: null,
      spokenReply: question,
      clearPending: false,
      _nextState: { ...state, pending: Q.UNKNOWN_PRICE, unknownName: name, lastQuestion: question },
    };
  }

  if (state.pending === Q.UNKNOWN_PRICE) {
    if (isNo(norm)) {
      return { handled: true, action: 'cancel', payload: null, spokenReply: 'ठीक है।', clearPending: true };
    }
    const priceMatch = norm.match(/\d+(?:\.\d+)?/);
    const price = priceMatch ? parseFloat(priceMatch[0]) : parseNumberWord(norm);
    if (!price || price <= 0) {
      return {
        handled: true,
        action: 'retry',
        payload: null,
        spokenReply: 'भाव साफ़ नहीं आया। कितने रुपये का है?',
        clearPending: false,
      };
    }
    const name = state.unknownName;
    const question = `${name}, ₹${price} — सही है? हाँ बोलिए।`;
    return {
      handled: true,
      action: null,
      payload: null,
      spokenReply: question,
      clearPending: false,
      _nextState: { ...state, pending: Q.UNKNOWN_CONFIRM, unknownPrice: price, lastQuestion: question },
    };
  }

  if (state.pending === Q.UNKNOWN_CONFIRM) {
    if (isYes(norm)) {
      const newItem = {
        id: `custom-${Date.now()}`,
        name: state.unknownName,
        hindi: state.unknownName,
        marathi: state.unknownName,
        english: state.unknownName,
        emoji: '📦',
        qty: state.qty ?? 1,
        unit: state.unit ?? 'piece',
        price: state.unknownPrice,
        subtotal: (state.qty ?? 1) * state.unknownPrice,
      };
      return {
        handled: true,
        action: 'save_unknown',
        payload: newItem,
        spokenReply: 'नया सामान जुड़ गया।',
        clearPending: true,
      };
    }
    return {
      handled: true,
      action: 'cancel',
      payload: null,
      spokenReply: 'ठीक है, रद्द किया।',
      clearPending: true,
    };
  }

  return { handled: false, action: null, payload: null, spokenReply: '', clearPending: false };
}

function resolveItemChoice(state, norm, originalText) {
  const { candidates, qty, unit } = state;

  const numVal = parseNumberWord(norm) ?? (norm.match(/^\d+$/) ? parseInt(norm, 10) : null);
  if (numVal !== null && numVal >= 1 && numVal <= candidates.length) {
    const chosen = candidates[numVal - 1];
    recordPreference(chosen.item.id);
    return makeItemChoiceResult(chosen.item, qty, unit);
  }

  const normKey = toPhoneticKey(norm);
  const matchInCandidates = candidates
    .map((c) => {
      const terms = [c.item.english, c.item.hindi, c.item.marathi, ...c.item.aliases];
      const hit = terms.some((t) => {
        const tn = normalizeText(t);
        const tk = toPhoneticKey(t);
        return tn.includes(norm) || norm.includes(tn) || tk.includes(normKey) || normKey.includes(tk);
      });
      return { c, hit };
    })
    .filter((x) => x.hit);

  if (matchInCandidates.length === 1) {
    const chosen = matchInCandidates[0].c;
    recordPreference(chosen.item.id);
    return makeItemChoiceResult(chosen.item, qty, unit);
  }

  const globalMatch = findItem(originalText);
  if (globalMatch.item && globalMatch.confidence >= 0.7) {
    recordPreference(globalMatch.item.id);
    return makeItemChoiceResult(globalMatch.item, qty, unit);
  }

  const names = candidates.slice(0, 3).map((c) => c.item.hindi).join(' या ');
  return {
    handled: true,
    action: 'retry',
    payload: null,
    spokenReply: `समझ नहीं आया। ${names}?`,
    clearPending: false,
  };
}

function makeItemChoiceResult(item, qty, unit) {
  return {
    handled: true,
    action: 'add_item',
    payload: {
      id: item.id,
      name: item.english,
      hindi: item.hindi,
      marathi: item.marathi,
      emoji: item.emoji,
      qty: qty ?? 1,
      unit: unit ?? item.unit,
      price: item.price,
    },
    spokenReply: `${item.hindi} जुड़ा।`,
    clearPending: true,
  };
}

export function clearDialog(state) {
  return {
    ...state,
    pending: null,
    candidates: [],
    billSnapshot: null,
    saleSnapshot: null,
    paymentMode: null,
    customer: null,
    matchedCustomer: null,
    knownCustomers: [],
    phone: null,
    restockData: null,
    missingPriceItem: null,
    paymentConfirmData: null,
    lastQuestion: '',
  };
}
