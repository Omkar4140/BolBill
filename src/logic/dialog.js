/**
 * dialog.js — pending-question state machine for BolBill (no browser APIs).
 *
 * Supports:
 * - AMBIGUOUS: "Kaun sa tel?" with candidate cards + preference memory
 * - LOW_CONF: top 3 matches as cards ("Parle-G ya Parle Monaco?")
 * - BIG_NUMBER: qty > 20 or total > Rs 1000 requires "haan"
 * - UNKNOWN_NAME / UNKNOWN_PRICE / UNKNOWN_CONFIRM: add unknown item
 * - ASK_CUSTOMER / ASK_WHATSAPP: after confirm -> cash / udhaar / wa.me permission
 * - RESTOCK_CONFIRM: confirm stock addition ("Sahi hai?" -> "haan")
 * - MISSING_PRICE: ask price for item marked "price needed" at first sale
 * - failureCount: tap-grid fallback after 2 failures
 */

import { normalizeText, toPhoneticKey } from './normalize.js';
import { parseNumberWord } from './numbers.js';
import { findItem } from './matcher.js';

export const Q = {
  AMBIGUOUS: 'ambiguous',
  LOW_CONF: 'low_conf',
  BIG_NUMBER: 'big_number',
  UNKNOWN_NAME: 'unknown_name',
  UNKNOWN_PRICE: 'unknown_price',
  UNKNOWN_CONFIRM: 'unknown_confirm',
  ASK_CUSTOMER: 'ask_customer',
  ASK_WHATSAPP: 'ask_whatsapp',
  RESTOCK_CONFIRM: 'restock_confirm',
  MISSING_PRICE: 'missing_price',
};

const YES_WORDS = new Set([
  'haan', 'ha', 'yes', 'ho', 'barobar', 'pakka', 'theek', 'sahi', 'sahi hai',
  'हाँ', 'हां', 'हो', 'बरोबर', 'पक्का', 'ठीक', 'सही', 'सही है',
]);
const NO_WORDS = new Set([
  'nahi', 'nahin', 'na', 'no', 'nope',
  'नहीं', 'नही', 'ना', 'नाही',
]);
const CANCEL_WORDS = new Set([
  'cancel', 'band karo', 'रद्द', 'बंद करो',
]);
const CASH_WORDS = new Set([
  'cash', 'nakad', 'nagad', 'नकद', 'रोख', 'कैश',
]);

function isYes(norm) {
  return YES_WORDS.has(norm) || [...YES_WORDS].some((w) => norm === normalizeText(w));
}
function isNo(norm) {
  return NO_WORDS.has(norm) || [...NO_WORDS].some((w) => norm === normalizeText(w));
}
function isCancel(norm) {
  return CANCEL_WORDS.has(norm) || [...CANCEL_WORDS].some((w) => norm.includes(normalizeText(w)));
}
function isCash(norm) {
  return CASH_WORDS.has(norm) || [...CASH_WORDS].some((w) => norm === normalizeText(w));
}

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
    phone: null,
    restockData: null,
    missingPriceItem: null,
  };
}

export function askAmbiguous(state, candidates, qty, unit) {
  const sorted = sortByPreference(candidates);
  const names = sorted.slice(0, 3).map((c) => c.item.hindi).join(' या ');
  return {
    state: { ...state, pending: Q.AMBIGUOUS, candidates: sorted, qty, unit },
    response: {
      questionType: Q.AMBIGUOUS,
      question: `कौन सा — ${names}?`,
      candidates: sorted.slice(0, 3),
    },
  };
}

export function askLowConf(state, candidates, qty, unit) {
  const sorted = sortByPreference(candidates);
  const names = sorted.slice(0, 3).map((c) => c.item.hindi).join(' या ');
  return {
    state: { ...state, pending: Q.LOW_CONF, candidates: sorted, qty, unit },
    response: {
      questionType: Q.LOW_CONF,
      question: `${names}?`,
      candidates: sorted.slice(0, 3),
    },
  };
}

export function askBigNumber(state, bill, spokenText) {
  return {
    state: { ...state, pending: Q.BIG_NUMBER, billSnapshot: bill, spokenBill: spokenText },
    response: {
      questionType: Q.BIG_NUMBER,
      question: `${spokenText} — पक्का?`,
      candidates: [],
    },
  };
}

export function askUnknownItem(state, rawText, qty = 1, unit = 'piece') {
  return {
    state: {
      ...state,
      pending: Q.UNKNOWN_NAME,
      unknownRaw: rawText,
      unknownName: null,
      unknownPrice: null,
      qty,
      unit,
    },
    response: {
      questionType: Q.UNKNOWN_NAME,
      question: 'यह सामान नहीं मिला। नाम बताइए।',
      candidates: [],
    },
  };
}

export function askCustomer(state, sale) {
  return {
    state: {
      ...state,
      pending: Q.ASK_CUSTOMER,
      saleSnapshot: sale,
      phone: null,
    },
    response: {
      questionType: Q.ASK_CUSTOMER,
      question: 'बिल बन गया। किसके नाम?',
      candidates: [],
    },
  };
}

export function askRestockConfirm(state, item, qty, currentStock) {
  const newStock = Math.round((currentStock + qty) * 100) / 100;
  return {
    state: {
      ...state,
      pending: Q.RESTOCK_CONFIRM,
      restockData: { item, qty, newStock },
    },
    response: {
      questionType: Q.RESTOCK_CONFIRM,
      question: `${item.hindi}, ${qty} ${item.unit} जोड़ें। अभी स्टॉक ${newStock}। सही है?`,
      candidates: [],
    },
  };
}

export function askMissingPrice(state, item, qty = 1, unit = null) {
  return {
    state: {
      ...state,
      pending: Q.MISSING_PRICE,
      missingPriceItem: item,
      qty,
      unit: unit ?? item.unit,
    },
    response: {
      questionType: Q.MISSING_PRICE,
      question: `${item.hindi} का भाव डालिए। कितने रुपये?`,
      candidates: [],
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
  let cleaned = rawText.trim();
  for (const re of suffixes) {
    cleaned = cleaned.replace(re, '').trim();
  }
  if (!cleaned) cleaned = norm;
  return cleaned;
}

function extractPhone(text) {
  const digits = text.replace(/\D/g, '');
  if (digits.length === 10) return digits;
  const match = text.match(/\b(\d{10})\b/);
  return match ? match[1] : null;
}

export function resolveDialog(state, text) {
  const norm = normalizeText(text);

  if (!state.pending) {
    return { handled: false, action: null, payload: null, spokenReply: '', clearPending: false };
  }

  if (isCancel(norm)) {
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

  if (state.pending === Q.ASK_CUSTOMER) {
    if (isCash(norm) || isNo(norm)) {
      return {
        handled: true,
        action: 'confirm_cash',
        payload: state.saleSnapshot,
        spokenReply: 'नकद जमा हुआ।',
        clearPending: true,
      };
    }

    const phone = extractPhone(norm);
    if (phone) {
      return {
        handled: true,
        action: null,
        payload: null,
        spokenReply: 'बिल भेजने के लिए इजाज़त है?',
        clearPending: false,
        _nextState: { ...state, pending: Q.ASK_WHATSAPP, phone },
      };
    }

    const customer = extractCustomerName(norm, text);
    if (customer) {
      return {
        handled: true,
        action: 'confirm_udhaar',
        payload: { sale: state.saleSnapshot, customer },
        spokenReply: `${customer} के नाम उधार लिखा गया।`,
        clearPending: true,
      };
    }

    return {
      handled: true,
      action: 'retry',
      payload: null,
      spokenReply: 'किसके नाम? नाम, कैश या फ़ोन नंबर बोलिए।',
      clearPending: false,
    };
  }

  if (state.pending === Q.ASK_WHATSAPP) {
    if (isYes(norm)) {
      return {
        handled: true,
        action: 'open_whatsapp',
        payload: { phone: state.phone, sale: state.saleSnapshot },
        spokenReply: 'व्हाट्सएप पर बिल भेज रहे हैं।',
        clearPending: true,
      };
    }
    if (isNo(norm)) {
      return {
        handled: true,
        action: 'cancel',
        payload: null,
        spokenReply: 'ठीक है, बिल नहीं भेजा।',
        clearPending: true,
      };
    }
    return {
      handled: true,
      action: 'retry',
      payload: null,
      spokenReply: 'बिल भेजने के लिए इजाज़त है? हाँ या नहीं बोलिए।',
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
    return {
      handled: true,
      action: null,
      payload: null,
      spokenReply: `${name} — इसका भाव क्या है?`,
      clearPending: false,
      _nextState: { ...state, pending: Q.UNKNOWN_PRICE, unknownName: name },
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
    return {
      handled: true,
      action: null,
      payload: null,
      spokenReply: `${name}, ₹${price} — सही है? हाँ बोलिए।`,
      clearPending: false,
      _nextState: { ...state, pending: Q.UNKNOWN_CONFIRM, unknownPrice: price },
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
    phone: null,
    restockData: null,
    missingPriceItem: null,
  };
}
