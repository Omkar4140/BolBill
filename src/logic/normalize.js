/**
 * normalize.js — text normalisation for BolBill parser (no browser APIs).
 * Works on both Devanagari and Roman input.
 */

// Devanagari digit → ASCII digit
const DEVA_DIGIT_MAP = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

/**
 * Coarse Devanagari consonant/vowel → Roman phonetic map.
 * Covers the most common kirana vocabulary; not a full transliteration.
 */
const DEVA_TO_ROMAN = {
  // vowels (independent)
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ii', 'उ': 'u', 'ऊ': 'uu',
  'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'अं': 'an', 'अः': 'ah',
  // consonants
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'व': 'w',
  'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
  'ळ': 'l', 'ड़': 'r', 'ढ़': 'rh',
  'क्ष': 'ksh', 'त्र': 'tr', 'ज्ञ': 'gn',
  // matras (dependent vowels)
  'ा': 'aa', 'ि': 'i', 'ी': 'ii', 'ु': 'u', 'ू': 'uu',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
  'ं': 'n', 'ः': 'h', 'ँ': 'n', '़': '',
  '्': '',  // halant (suppress vowel)
  'ॉ': 'o',
};

/**
 * Transliterate a Devanagari string to a Roman phonetic key.
 * Unknown characters are passed through lowercased.
 */
export function devaToRoman(text) {
  let out = '';
  for (const ch of text) {
    if (DEVA_TO_ROMAN[ch] !== undefined) {
      out += DEVA_TO_ROMAN[ch];
    } else if (DEVA_DIGIT_MAP[ch]) {
      out += DEVA_DIGIT_MAP[ch];
    } else {
      out += ch.toLowerCase();
    }
  }
  return out;
}

/**
 * Returns true if the string contains Devanagari characters.
 */
export function hasDevanagari(text) {
  return /[\u0900-\u097F]/.test(text);
}

/**
 * Convert Devanagari digits to ASCII digits.
 */
export function convertDevaDigits(text) {
  return text.replace(/[०-९]/g, (d) => DEVA_DIGIT_MAP[d] ?? d);
}

/**
 * normalizeText(text) → lowercase, Devanagari digits → ASCII, strip
 * punctuation (keep spaces and hyphens between words).
 * Returns the original Roman/Devanagari form; use toPhoneticKey for matching.
 */
export function normalizeText(text) {
  if (typeof text !== 'string') return '';
  let s = text.trim();
  s = convertDevaDigits(s);
  // strip punctuation except hyphen-between-letters and apostrophe
  s = s.replace(/[^\w\u0900-\u097F\s\-']/gu, ' ');
  s = s.replace(/\s+/g, ' ').trim().toLowerCase();
  return s;
}

/**
 * toPhoneticKey(text) → a normalised Roman phonetic string usable as a
 * comparison key for fuzzy matching across both scripts.
 */
export function toPhoneticKey(text) {
  const norm = normalizeText(text);
  if (!hasDevanagari(norm)) return norm;
  return devaToRoman(norm).replace(/\s+/g, ' ').trim();
}
