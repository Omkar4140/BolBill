/**
 * spokenTotal.js — convert a rupee amount to Devanagari Hindi words.
 * No browser APIs.
 *
 * Examples:
 *   spokenTotal(160)  → "एक सौ साठ रुपये"
 *   spokenTotal(14)   → "चौदह रुपये"
 *   spokenTotal(1250) → "एक हज़ार दो सौ पचास रुपये"
 */

const ONES = [
  '', 'एक', 'दो', 'तीन', 'चार', 'पाँच',
  'छह', 'सात', 'आठ', 'नौ', 'दस',
  'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह',
  'सोलह', 'सत्रह', 'अठारह', 'उन्नीस',
];

const TENS = [
  '', '', 'बीस', 'तीस', 'चालीस',
  'पचास', 'साठ', 'सत्तर', 'अस्सी', 'नब्बे',
];

// Special compound forms for 21-99
const COMPOUND = {
  21: 'इक्कीस', 22: 'बाईस', 23: 'तेईस', 24: 'चौबीस', 25: 'पच्चीस',
  26: 'छब्बीस', 27: 'सत्ताईस', 28: 'अट्ठाईस', 29: 'उनतीस',
  31: 'इकतीस', 32: 'बत्तीस', 33: 'तैंतीस', 34: 'चौंतीस', 35: 'पैंतीस',
  36: 'छत्तीस', 37: 'सैंतीस', 38: 'अड़तीस', 39: 'उनतालीस',
  41: 'इकतालीस', 42: 'बयालीस', 43: 'तैंतालीस', 44: 'चवालीस', 45: 'पैंतालीस',
  46: 'छियालीस', 47: 'सैंतालीस', 48: 'अड़तालीस', 49: 'उनचास',
  51: 'इक्यावन', 52: 'बावन', 53: 'तिरपन', 54: 'चौवन', 55: 'पचपन',
  56: 'छप्पन', 57: 'सत्तावन', 58: 'अट्ठावन', 59: 'उनसठ',
  61: 'इकसठ', 62: 'बासठ', 63: 'तिरसठ', 64: 'चौंसठ', 65: 'पैंसठ',
  66: 'छियासठ', 67: 'सड़सठ', 68: 'अड़सठ', 69: 'उनहत्तर',
  71: 'इकहत्तर', 72: 'बहत्तर', 73: 'तिहत्तर', 74: 'चौहत्तर', 75: 'पचहत्तर',
  76: 'छिहत्तर', 77: 'सतहत्तर', 78: 'अठहत्तर', 79: 'उन्यासी',
  81: 'इक्यासी', 82: 'बयासी', 83: 'तिरासी', 84: 'चौरासी', 85: 'पचासी',
  86: 'छियासी', 87: 'सत्तासी', 88: 'अट्ठासी', 89: 'नवासी',
  91: 'इक्यानवे', 92: 'बानवे', 93: 'तिरानवे', 94: 'चौरानवे', 95: 'पचानवे',
  96: 'छियानवे', 97: 'सत्तानवे', 98: 'अट्ठानवे', 99: 'निन्यानवे',
};

function twoDigits(n) {
  if (n <= 0) return '';
  if (n < 20) return ONES[n];
  if (COMPOUND[n]) return COMPOUND[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  if (o === 0) return TENS[t];
  return TENS[t] + ' ' + ONES[o];
}

function threeDigits(n) {
  if (n < 100) return twoDigits(n);
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const prefix = (h === 1 ? 'एक' : ONES[h]) + ' सौ';
  if (rem === 0) return prefix;
  return prefix + ' ' + twoDigits(rem);
}

/**
 * numberToHindiWords(n) → Devanagari Hindi words for integer n (0–9999).
 */
function numberToHindiWords(n) {
  if (n === 0) return 'शून्य';
  if (n < 0) return 'माइनस ' + numberToHindiWords(-n);

  let result = '';

  const thousands = Math.floor(n / 1000);
  const rem = n % 1000;

  if (thousands > 0) {
    result += (thousands === 1 ? 'एक' : twoDigits(thousands)) + ' हज़ार';
    if (rem > 0) result += ' ';
  }

  if (rem > 0) {
    result += threeDigits(rem);
  }

  return result.trim();
}

/**
 * spokenTotal(amountRs) → string in Devanagari Hindi
 * Handles integer rupees and common half-rupee increments.
 *
 * @param {number} amountRs
 * @returns {string}
 */
export function spokenTotal(amountRs) {
  const rupees = Math.floor(amountRs);
  const paisa = Math.round((amountRs - rupees) * 100);

  let parts = [];

  if (rupees > 0 || paisa === 0) {
    parts.push(numberToHindiWords(rupees) + ' रुपये');
  }

  if (paisa === 50) {
    parts.push('पचास पैसे');
  } else if (paisa > 0) {
    parts.push(twoDigits(paisa) + ' पैसे');
  }

  return parts.join(' और ');
}
