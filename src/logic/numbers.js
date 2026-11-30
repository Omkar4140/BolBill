/**
 * numbers.js — number-word ↔ numeric value for Hindi, Marathi and Hinglish.
 * No browser APIs. Accepts both Devanagari and Roman scripts.
 */

// Map: word (lowercase Roman OR Devanagari) → numeric value
export const NUMBER_WORD_MAP = new Map([
  // --- fractions ---
  ['paav', 0.25], ['पाव', 0.25],
  ['aadha', 0.5], ['aadh', 0.5], ['आधा', 0.5], ['आधी', 0.5], ['आध', 0.5],
  ['dedh', 1.5], ['dhadh', 1.5], ['डेढ़', 1.5], ['डेढ', 1.5], ['दीड', 1.5],
  ['dhai', 2.5], ['dhhai', 2.5], ['ढाई', 2.5], ['अडीच', 2.5],

  // --- units ---
  ['ek', 1], ['एक', 1],
  ['do', 2], ['दो', 2],
  ['don', 2], ['दोन', 2],  // Marathi
  ['teen', 3], ['tin', 3], ['तीन', 3],
  ['chaar', 4], ['char', 4], ['चार', 4],
  ['paanch', 5], ['paach', 5], ['panch', 5], ['पाँच', 5], ['पाच', 5],
  ['chhah', 6], ['chhe', 6], ['sah', 6], ['छह', 6], ['सहा', 6],
  ['saat', 7], ['sat', 7], ['सात', 7],
  ['aath', 8], ['aath', 8], ['आठ', 8],
  ['nau', 9], ['nao', 9], ['नौ', 9],
  ['das', 10], ['daha', 10], ['दस', 10], ['दहा', 10],
  ['gyarah', 11], ['aakra', 11], ['ग्यारह', 11],
  ['barah', 12], ['bara', 12], ['बारह', 12],
  ['terah', 13], ['तेरह', 13],
  ['chaudah', 14], ['chauddha', 14], ['चौदह', 14],
  ['pandrah', 15], ['paandra', 15], ['पंद्रह', 15],
  ['solah', 16], ['sola', 16], ['सोलह', 16],
  ['satrah', 17], ['सत्रह', 17],
  ['atharah', 18], ['अठारह', 18],
  ['unnis', 19], ['एकोणीस', 19],
  ['bees', 20], ['vis', 20], ['बीस', 20], ['वीस', 20],
  ['pachees', 25], ['paccheese', 25], ['पच्चीस', 25],
  ['tees', 30], ['tis', 30], ['तीस', 30],
  ['chaalees', 40], ['chalees', 40], ['chalis', 40], ['चालीस', 40],
  ['pachaas', 50], ['pannas', 50], ['पचास', 50], ['पन्नास', 50],
  ['saath', 60], ['saath', 60], ['साठ', 60],
  ['sattar', 70], ['sath', 70], ['सत्तर', 70],
  ['assi', 80], ['ashi', 80], ['अस्सी', 80],
  ['nabbe', 90], ['nabbe', 90], ['नब्बे', 90],
  ['sau', 100], ['sho', 100], ['सौ', 100], ['शे', 100],
  ['hazaar', 1000], ['hajar', 1000], ['हज़ार', 1000], ['हजार', 1000],
]);

// Multipliers (must follow a number)
const MULTIPLIERS = new Map([
  ['sau', 100], ['सौ', 100], ['sho', 100], ['शे', 100],
  ['hazaar', 1000], ['hajar', 1000], ['हज़ार', 1000], ['हजार', 1000],
]);

/**
 * parseNumberWord(token) → number | null
 * Accepts a single lowercase Roman word or a Devanagari word.
 */
export function parseNumberWord(token) {
  if (!token) return null;
  const t = token.toLowerCase().trim();
  // plain digit string
  if (/^\d+(\.\d+)?$/.test(t)) return parseFloat(t);
  return NUMBER_WORD_MAP.get(t) ?? null;
}

/**
 * parseNumberTokens(tokens) → { value: number, consumed: number } | null
 * Greedily reads number-word tokens (e.g. ["do", "sau"] → 200).
 * Returns the numeric value and how many tokens were consumed.
 */
export function parseNumberTokens(tokens) {
  let i = 0;
  let total = 0;
  let current = 0;

  while (i < tokens.length) {
    const tok = tokens[i].toLowerCase().trim();

    // Skip empty
    if (!tok) { i++; continue; }

    // Check if it's a multiplier
    const mult = MULTIPLIERS.get(tok);
    if (mult !== undefined) {
      if (current === 0) current = 1;
      total += current * mult;
      current = 0;
      i++;
      continue;
    }

    const val = parseNumberWord(tok);
    if (val === null) break;

    // Fractions: add directly
    if (val < 1 && val > 0) {
      current += val;
    } else {
      current += val;
    }
    i++;
  }

  if (i === 0) return null;
  total += current;
  return { value: total, consumed: i };
}

/**
 * extractNumberAndRest(tokens) → { qty: number, rest: string[] } | null
 * Finds the first number sequence in a token array and returns the quantity
 * plus the remaining tokens.
 */
export function extractNumberAndRest(tokens) {
  for (let start = 0; start < tokens.length; start++) {
    const result = parseNumberTokens(tokens.slice(start));
    if (result && result.value > 0) {
      const rest = [
        ...tokens.slice(0, start),
        ...tokens.slice(start + result.consumed),
      ];
      return { qty: result.value, rest };
    }
  }
  return null;
}
