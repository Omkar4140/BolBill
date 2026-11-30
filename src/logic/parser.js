/**
 * parser.js — rule-based utterance parser for BolBill (no browser APIs).
 *
 * parseUtterance(text, context?) → ParseResult
 *
 * ParseResult matches the LLM JSON schema from the spec:
 * {
 *   intent: 'bill'|'fix'|'restock'|'udhaar'|'summary'|'confirm'|'cancel'|
 *           'price_update'|'yes'|'no'|'unknown',
 *   items: Array<{name, brand, qty, unit, price, confidence}>,
 *   fix: { action:'add'|'remove'|'set_qty'|'replace', target, replace_with } | null,
 *   customer: string | null,
 *   phone: string | null,
 *   payment_mode: 'cash'|'udhaar'|null,
 *   confidence: number,   // overall 0–1
 * }
 */

import { normalizeText, convertDevaDigits } from './normalize.js';
import { extractNumberAndRest, parseNumberWord, parseNumberTokens } from './numbers.js';
import { extractUnit } from './units.js';
import { findItem } from './matcher.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function tokenize(text) {
  return normalizeText(text).split(/\s+/).filter(Boolean);
}

function normJoined(text) {
  return normalizeText(text);
}

/** Check if the normalised string contains any of the given patterns */
function containsAny(norm, patterns) {
  return patterns.some((p) => norm.includes(normalizeText(p)));
}

// ---------------------------------------------------------------------------
// Intent detection: ordered by specificity (most specific first)
// ---------------------------------------------------------------------------

// --- exact / near-exact yes/no ---
const NO_EXACT = new Set(['nahi', 'nahin', 'na', 'nope', 'no', 'नहीं', 'नही', 'ना', 'नाही']);
const YES_EXACT = new Set(['haan', 'ha', 'yes', 'ho', 'हाँ', 'हां', 'हो']);

// --- confirm (also "pakka") ---
const CONFIRM_PATTERNS = ['pakka', 'pakka hai', 'theek hai', 'theek', 'पक्का', 'ठीक है', 'barobar', 'बरोबर'];

// --- cancel ---
const CANCEL_PATTERNS = ['cancel', 'band karo', 'mat karo', 'nahi chahiye', 'रद्द', 'बंद करो'];

// --- summary & cash query ---
const CASH_QUERY_PATTERNS = ['kitna cash', 'cash aaya', 'cash hua', 'कितना कैश', 'कैश आया', 'कैश कितना', 'नकद आया', 'रोख किती'];
const SUMMARY_PATTERNS = ['hisaab', 'hisab', 'summary', 'report', 'हिसाब', 'हिशोब', 'सारांश'];

// --- payment received: "Ramesh ne 200 diye", "Ramesh से 200 मिले", "Ramesh ke 200 jama" ---
const PAYMENT_RECEIVED_WORDS = new Set([
  'diye', 'diya', 'mile', 'mila', 'jama', 'paid',
  'दिए', 'दिया', 'मिले', 'मिला', 'जमा', 'मिळाले', 'दिले',
]);
const PAYMENT_CONNECTORS = new Set([
  'ne', 'se', 'ke', 'ka', 'ki', 'kadun', 'को', 'ने', 'से', 'के', 'का', 'की', 'कडून',
]);

// --- restock: "add karo", "jodo", etc. ---
const RESTOCK_PATTERNS = ['add karo', 'add kar', 'jodo', 'joda', 'jodat', 'stock mein', 'maal aaya', 'जोड़ो', 'जोडा', 'स्टॉक मे', 'माल आया'];
const RESTOCK_TRAILING = ['add karo', 'karo', 'add kar', 'जोड़ो', 'जोडा', 'karadya', 'kar'];

// --- remove ---
const REMOVE_PATTERNS = ['hata do', 'hatao', 'nikal do', 'हटा दो', 'हटाओ', 'निकाल दो', 'काढ'];

// --- replace: "X ki jagah Y" ---
const REPLACE_PATTERNS = ['ki jagah', 'ke badle', 'की जगह', 'के बदले', 'ऐवजी'];

// --- udhaar ---
const UDHAAR_PATTERNS = ['ke naam', 'naam pe', 'udhaar', 'udhar', 'khata', 'नाम पे', 'के नाम', 'उधार', 'खाता', 'नावावर'];

// --- price update ---
const PRICE_UPDATE_PATTERNS = ['ka bhav', 'ka daam', 'price update', 'rate badlo', 'का भाव', 'का दाम'];

// --- aur (add one more of item) ---
// Only "ek aur" / "X aur" at end, not "do kilo rice aur ek packet namak" mid-sentence
const AUR_TRAILING_RE = /\bek\s+aur\s*$|\bek\s+और\s*$|\bआणि\s*$/i;

// ---------------------------------------------------------------------------
// Parse a single item phrase: "do kilo atta"
// Returns item object or null
// ---------------------------------------------------------------------------
const TRAILING_FILLERS = new Set([
  'dya', 'द्या', 'dedo', 'dena', 'देना', 'chahiye', 'चाहिए',
  'hava', 'हवा', 'pahije', 'पाहिजे', 'please', 'pls', 'de', 'दे', 'do', 'दो',
]);

function stripTrailingFillers(tokens) {
  const out = [...tokens];
  while (out.length > 1 && TRAILING_FILLERS.has(out[out.length - 1])) {
    out.pop();
  }
  return out;
}

function parseItemPhrase(tokens) {
  if (!tokens.length) return null;

  // 1. Extract number
  const numResult = extractNumberAndRest(tokens);
  let qty = 1;
  let rest = tokens;
  if (numResult) {
    qty = numResult.qty;
    rest = numResult.rest;
  }

  // 2. Extract unit
  const { unit, rest: rawItemTokens } = extractUnit(rest);

  // 3. Strip trailing polite request words ("dya", "द्या", "de do", "chahiye")
  const itemTokens = stripTrailingFillers(rawItemTokens);

  // 4. Match item name from remaining tokens
  const query = itemTokens.join(' ');
  if (!query) return null;

  const matchResult = findItem(query);
  if (!matchResult.item) return null;

  return {
    name: matchResult.item.english,
    brand: matchResult.item.brands[0] ?? '',
    qty,
    unit: unit ?? matchResult.item.unit,
    price: matchResult.item.price,
    confidence: matchResult.confidence,
    query,
    _item: matchResult.item,
    _candidates: matchResult.candidates,
  };
}

// ---------------------------------------------------------------------------
// Split utterance on conjunctions ONLY when there are multiple items
// ---------------------------------------------------------------------------
const CONJUNCTION_RE = /,\s*|\s+aur\s+|\s+ani\s+|\s+और\s+|\s+आणि\s+|\s+तथा\s+/gi;

function splitPhrases(text) {
  const parts = text.split(CONJUNCTION_RE).map((s) => s.trim()).filter(Boolean);
  return parts.length > 0 ? parts : [text];
}

// ---------------------------------------------------------------------------
// Strip restock trailing command words from token list
// ---------------------------------------------------------------------------
function stripRestockSuffix(tokens) {
  const trail = [...RESTOCK_TRAILING].map((w) => normalizeText(w));
  while (tokens.length > 0 && trail.includes(tokens[tokens.length - 1])) {
    tokens = tokens.slice(0, -1);
  }
  return tokens;
}

// ---------------------------------------------------------------------------
// Main exported function
// ---------------------------------------------------------------------------

/**
 * parseUtterance(text, context?) → ParseResult
 *
 * context (optional): {
 *   lastItem: catalogue item (for "aur"/"nahi" fixes),
 *   lang: 'hi'|'mr'|'hinglish',
 * }
 */
export function parseUtterance(text, context = {}) {
  const norm = normJoined(text);
  const tokens = tokenize(text);

  const result = {
    intent: 'unknown',
    items: [],
    fix: null,
    customer: null,
    phone: null,
    payment_mode: null,
    confidence: 0,
  };

  if (!norm) return result;

  // --- yes / no (single or double word only) ---
  const isBareNo = NO_EXACT.has(norm);
  const isBareYes = YES_EXACT.has(norm);

  if (isBareNo && tokens.length <= 2) {
    result.intent = 'no';
    result.confidence = 1;
    return result;
  }
  if (isBareYes && tokens.length <= 2) {
    result.intent = 'yes';
    result.confidence = 1;
    return result;
  }

  // --- cancel ---
  if (containsAny(norm, CANCEL_PATTERNS)) {
    result.intent = 'cancel';
    result.confidence = 0.95;
    return result;
  }

  // --- cash query ("आज कितना कैश आया") & summary ---
  if (containsAny(norm, CASH_QUERY_PATTERNS)) {
    result.intent = 'summary';
    result.summary_type = 'cash';
    result.confidence = 0.9;
    return result;
  }

  if (containsAny(norm, SUMMARY_PATTERNS)) {
    result.intent = 'summary';
    result.confidence = 0.9;
    return result;
  }

  // --- payment received: "Ramesh ne 200 diye", "रमेश से 200 मिले" ---
  const hasPaymentWord = tokens.some((t) => PAYMENT_RECEIVED_WORDS.has(t)) ||
    containsAny(norm, ['wapas diye', 'jama kiye', 'jama karo', 'payment received', 'वापस दिए', 'जमा किए']);

  if (hasPaymentWord && !containsAny(norm, UDHAAR_PATTERNS)) {
    let amount = null;
    const digitMatch = norm.match(/\b(\d+(?:\.\d+)?)\b/);
    if (digitMatch) {
      amount = parseFloat(digitMatch[1]);
    } else {
      for (let i = 0; i < tokens.length; i += 1) {
        if (parseNumberWord(tokens[i]) !== null) {
          const parsed = parseNumberTokens(tokens.slice(i));
          if (parsed && parsed.value > 0) {
            amount = parsed.value;
            break;
          }
        }
      }
    }

    // Extract customer name cleanly (preserve Roman capitalization from raw text)
    const rawClean = convertDevaDigits(text).replace(/[।,.!?]+/g, ' ').trim();
    const rawTokens = rawClean.split(/\s+/).filter(Boolean);
    const nameTokens = [];
    for (let i = 0; i < rawTokens.length; i += 1) {
      const low = rawTokens[i].toLowerCase();
      if (
        PAYMENT_CONNECTORS.has(low) ||
        PAYMENT_RECEIVED_WORDS.has(low) ||
        /^\d+(?:\.\d+)?$/.test(low) ||
        parseNumberWord(low) !== null
      ) {
        break;
      }
      nameTokens.push(rawTokens[i]);
    }
    const customer = nameTokens.join(' ').trim() || null;

    if (customer && amount && amount > 0) {
      result.intent = 'payment_received';
      result.customer = customer;
      result.amount = amount;
      result.payment_mode = 'cash';
      result.confidence = 0.9;
      return result;
    }
  }

  // --- udhaar: "Ramesh ke naam pe likho" ---
  if (containsAny(norm, UDHAAR_PATTERNS)) {
    // Look for customer name: text before the udhaar keyword
    let customer = null;
    for (const p of UDHAAR_PATTERNS) {
      const pNorm = normalizeText(p);
      const idx = norm.indexOf(pNorm);
      if (idx > 0) {
        // Strip trailing conjunctions/particles (ke, ka, ki, etc.)
        customer = norm.slice(0, idx).replace(/\s+(ke|ka|ki|के|का|की)\s*$/, '').trim();
        break;
      }
    }
    const phoneMatch = norm.match(/\b\d{10}\b/);
    result.intent = 'udhaar';
    result.customer = customer || null;
    result.phone = phoneMatch ? phoneMatch[0] : null;
    result.payment_mode = 'udhaar';
    result.confidence = 0.85;
    return result;
  }

  // --- cash payment ---
  if (norm === 'cash' || containsAny(norm, ['cash mein', 'nakad'])) {
    result.intent = 'confirm';
    result.payment_mode = 'cash';
    result.confidence = 0.9;
    return result;
  }

  // --- price update: "Aashirvaad atta 250" or "atta ka bhav 50" ---
  const trailingPriceMatch = norm.match(/(\d+(?:\.\d+)?)\s*$/);
  const { unit: hasUnitInTokens } = extractUnit(tokens);
  const firstTokIsNum = parseNumberWord(tokens[0]) !== null;
  const isBarePriceUpdate =
    Boolean(trailingPriceMatch) &&
    tokens.length >= 2 &&
    !hasUnitInTokens &&
    (!firstTokIsNum || context.mode === 'prices') &&
    !containsAny(norm, RESTOCK_PATTERNS);

  if (containsAny(norm, PRICE_UPDATE_PATTERNS) || isBarePriceUpdate) {
    const price = trailingPriceMatch ? parseFloat(trailingPriceMatch[1]) : null;
    let itemNorm = trailingPriceMatch
      ? norm.slice(0, norm.lastIndexOf(trailingPriceMatch[0])).trim()
      : norm;
    for (const p of PRICE_UPDATE_PATTERNS) {
      itemNorm = itemNorm.replace(normalizeText(p), '').trim();
    }
    const matchResult = findItem(itemNorm);
    result.intent = 'price_update';
    if (matchResult.item) {
      result.items = [{
        id: matchResult.item.id,
        name: matchResult.item.english,
        brand: matchResult.item.brands[0] ?? '',
        qty: 0,
        unit: matchResult.item.unit,
        price,
        confidence: matchResult.confidence,
      }];
    }
    result.confidence = matchResult.item ? Math.max(0.8, matchResult.confidence) : 0.4;
    return result;
  }

  // --- restock: "50 packet Maggi add karo" ---
  if (containsAny(norm, RESTOCK_PATTERNS)) {
    let cleanTokens = stripRestockSuffix(tokens);
    // Also filter out interior keywords
    cleanTokens = cleanTokens.filter(
      (t) => !['add', 'stock', 'mein', 'maal', 'aaya'].includes(t) &&
             !['जोड़ो', 'जोडा', 'स्टॉक', 'कारो'].includes(t)
    );
    const item = parseItemPhrase(cleanTokens);
    result.intent = 'restock';
    if (item) {
      result.items = [{
        id: item._item.id,
        name: item.name,
        brand: item.brand,
        qty: item.qty,
        unit: item.unit,
        price: item.price,
        confidence: item.confidence,
      }];
      result.confidence = item.confidence * 0.95;
    } else {
      result.confidence = 0.5;
    }
    return result;
  }

  // --- fix: remove "tel hata do" ---
  if (containsAny(norm, REMOVE_PATTERNS)) {
    const removedNorm = REMOVE_PATTERNS.reduce((s, p) => s.replace(normalizeText(p), ''), norm).trim();
    const matchResult = findItem(removedNorm);
    result.intent = 'fix';
    result.fix = {
      action: 'remove',
      target: matchResult.item?.id ?? null,
      replace_with: null,
    };
    result.confidence = matchResult.item ? matchResult.confidence * 0.9 : 0.4;
    return result;
  }

  // --- fix: replace "atta ki jagah chawal" ---
  for (const repWord of REPLACE_PATTERNS) {
    const rk = normalizeText(repWord);
    if (norm.includes(rk)) {
      const idx = norm.indexOf(rk);
      const beforePart = norm.slice(0, idx).trim();
      const afterPart = norm.slice(idx + rk.length).trim();
      const fromMatch = findItem(beforePart);
      const toMatch = findItem(afterPart);
      result.intent = 'fix';
      result.fix = {
        action: 'replace',
        target: fromMatch.item?.id ?? null,
        replace_with: toMatch.item?.id ?? null,
      };
      result.confidence = Math.min(fromMatch.confidence, toMatch.confidence) * 0.9;
      return result;
    }
  }

  // --- fix: set quantity "nahi teen kilo" ---
  // Only if starts with a no-word
  const startsWithNo = NO_EXACT.has(tokens[0]) ||
    tokens[0] === 'nahi' || tokens[0] === 'नहीं' || tokens[0] === 'नाही';

  if (startsWithNo && tokens.length > 1) {
    const fixTokens = tokens.slice(1);
    const numResult = extractNumberAndRest(fixTokens);
    result.intent = 'fix';
    result.fix = {
      action: 'set_qty',
      target: context.lastItem?.id ?? null,
      replace_with: null,
      qty: numResult?.qty ?? null,
    };
    result.confidence = numResult ? 0.85 : 0.5;
    return result;
  }

  // --- fix: add with "ek aur" trailing pattern ---
  if (AUR_TRAILING_RE.test(text)) {
    const itemText = norm.replace(/(ek\s+aur|ek\s+and|ek\s+और)\s*$/i, '').trim();
    const numResult = extractNumberAndRest(itemText.split(/\s+/).filter(Boolean));
    const matchResult = findItem(numResult ? numResult.rest.join(' ') : itemText);
    result.intent = 'fix';
    result.fix = {
      action: 'add',
      target: matchResult.item?.id ?? context.lastItem?.id ?? null,
      replace_with: null,
      qty: numResult?.qty ?? 1,
    };
    result.confidence = matchResult.item ? matchResult.confidence * 0.9 : 0.6;
    return result;
  }

  // --- confirm ("pakka", "theek hai") ---
  if (containsAny(norm, CONFIRM_PATTERNS)) {
    result.intent = 'confirm';
    result.confidence = 0.95;
    return result;
  }

  // --- bill: default intent ---
  const phrases = splitPhrases(text);
  const parsedItems = [];

  for (const phrase of phrases) {
    const pTokens = tokenize(phrase);
    const item = parseItemPhrase(pTokens);
    if (item) {
      parsedItems.push({
        name: item.name,
        brand: item.brand,
        qty: item.qty,
        unit: item.unit,
        price: item.price,
        confidence: item.confidence,
        query: item.query,
      });
    }
  }

  if (parsedItems.length) {
    result.intent = 'bill';
    result.items = parsedItems;
    result.confidence =
      parsedItems.reduce((s, it) => s + it.confidence, 0) / parsedItems.length;
  } else {
    result.intent = 'unknown';
    result.confidence = 0;
  }

  return result;
}
