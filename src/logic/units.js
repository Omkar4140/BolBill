/**
 * units.js — unit normalisation for BolBill (no browser APIs).
 * Accepts both Devanagari and Roman inputs.
 */

/** Canonical unit names */
export const UNITS = ['kg', 'gram', 'litre', 'ml', 'packet', 'dozen', 'piece'];

/**
 * Map: alias (lowercase) → canonical unit name
 */
export const UNIT_ALIAS_MAP = new Map([
  // kg
  ['kg', 'kg'], ['kilo', 'kg'], ['kgs', 'kg'], ['kilogram', 'kg'],
  ['किलो', 'kg'], ['किलोग्राम', 'kg'], ['किलो.', 'kg'],
  // gram
  ['gram', 'gram'], ['gm', 'gram'], ['g', 'gram'], ['grams', 'gram'], ['grm', 'gram'],
  ['ग्राम', 'gram'], ['ग्राम.', 'gram'],
  // litre
  ['litre', 'litre'], ['liter', 'litre'], ['l', 'litre'], ['lt', 'litre'], ['ltr', 'litre'],
  ['liters', 'litre'], ['litres', 'litre'],
  ['लीटर', 'litre'], ['लिटर', 'litre'], ['लीटर.', 'litre'],
  // ml
  ['ml', 'ml'], ['milliliter', 'ml'], ['millilitre', 'ml'],
  ['मि.ली.', 'ml'], ['मिलीलीटर', 'ml'],
  // packet
  ['packet', 'packet'], ['pack', 'packet'], ['packets', 'packet'], ['pkt', 'packet'], ['packs', 'packet'],
  ['पैकेट', 'packet'], ['पॅकेट', 'packet'], ['पैकेट.', 'packet'],
  // dozen
  ['dozen', 'dozen'], ['dz', 'dozen'],
  ['दर्जन', 'dozen'], ['डझन', 'dozen'],
  // piece
  ['piece', 'piece'], ['pieces', 'piece'], ['pc', 'piece'], ['pcs', 'piece'],
  ['nos', 'piece'], ['number', 'piece'],
  ['पीस', 'piece'], ['पीस.', 'piece'], ['नग', 'piece'],
]);

/**
 * parseUnit(token) → canonical unit string | null
 */
export function parseUnit(token) {
  if (!token) return null;
  return UNIT_ALIAS_MAP.get(token.toLowerCase().trim()) ?? null;
}

/**
 * Conversion factors to a base unit per canonical unit.
 * kg → grams: 1 kg = 1000 g
 * litre → ml: 1 litre = 1000 ml
 */
export const CONVERSIONS = {
  gram: { base: 'kg', factor: 0.001 },   // 1 gram = 0.001 kg
  ml:   { base: 'litre', factor: 0.001 }, // 1 ml = 0.001 litre
};

/**
 * toBaseUnit(qty, unit) → { qty: number, unit: string }
 * Converts to the canonical base unit (e.g. 500 gram → 0.5 kg).
 */
export function toBaseUnit(qty, unit) {
  const conv = CONVERSIONS[unit];
  if (!conv) return { qty, unit };
  return { qty: qty * conv.factor, unit: conv.base };
}

/**
 * extractUnit(tokens) → { unit: string | null, rest: string[] }
 * Finds the first unit token in an array, returns canonical unit + remaining tokens.
 */
export function extractUnit(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    const unit = parseUnit(tokens[i]);
    if (unit) {
      const rest = [...tokens.slice(0, i), ...tokens.slice(i + 1)];
      return { unit, rest };
    }
  }
  return { unit: null, rest: tokens };
}
