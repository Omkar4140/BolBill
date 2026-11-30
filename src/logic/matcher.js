/**
 * matcher.js — fuzzy catalogue matching using Fuse.js (no browser APIs).
 * Returns best match, confidence [0,1], and top-3 candidates.
 */
import Fuse from 'fuse.js';
import { CATALOGUE } from '../data/catalogue.js';
import { toPhoneticKey, normalizeText } from './normalize.js';

/**
 * Build a flat list of search documents from the catalogue.
 * Each document has a `searchKey` (phonetic Roman) derived from every
 * name, alias, brand so both Devanagari and Roman inputs hit the same index.
 */
function buildSearchDocs(catalogue) {
  const docs = [];
  for (const item of catalogue) {
    const terms = [
      item.hindi,
      item.marathi,
      item.english,
      ...item.brands,
      ...item.aliases,
    ].filter(Boolean);

    for (const term of terms) {
      docs.push({
        item,
        searchKey: toPhoneticKey(term),
        originalTerm: term,
      });
    }
  }
  return docs;
}

const SEARCH_DOCS = buildSearchDocs(CATALOGUE);

const FUSE = new Fuse(SEARCH_DOCS, {
  keys: ['searchKey'],
  threshold: 0.4,          // allow moderate typos / accent differences
  includeScore: true,
  minMatchCharLength: 2,
  useExtendedSearch: false,
  ignoreLocation: true,
  distance: 200,
});

/**
 * findItem(query) → { item, confidence, candidates }
 *
 * @param {string} query  — raw user text (Devanagari or Roman)
 * @returns {{
 *   item: object|null,
 *   confidence: number,         // 0–1; 1 = perfect
 *   candidates: Array<{item, confidence}>  // top-3
 * }}
 */
export function findItem(query) {
  if (!query) return { item: null, confidence: 0, candidates: [] };

  const key = toPhoneticKey(normalizeText(query));

  // Exact match check: collect ALL exact matches across all items
  const exactDocs = SEARCH_DOCS.filter((d) => d.searchKey === key);
  if (exactDocs.length > 0) {
    // Deduplicate by item id
    const seen = new Set();
    const exactItems = [];
    for (const doc of exactDocs) {
      if (!seen.has(doc.item.id)) {
        seen.add(doc.item.id);
        exactItems.push({ item: doc.item, confidence: 1 });
      }
    }
    return {
      item: exactItems[0].item,
      confidence: exactItems.length === 1 ? 1 : 0.95, // slight confidence drop when ambiguous
      candidates: exactItems,
    };
  }

  const results = FUSE.search(key);

  if (!results.length) {
    return { item: null, confidence: 0, candidates: [] };
  }

  // Fuse score is 0 (best) → 1 (worst); invert to our confidence scale
  const top3Items = [];
  const seen = new Set();

  for (const r of results) {
    const id = r.item.item.id;
    if (seen.has(id)) continue;
    seen.add(id);
    top3Items.push({
      item: r.item.item,
      confidence: +(1 - (r.score ?? 0)).toFixed(3),
    });
    if (top3Items.length === 3) break;
  }

  return {
    item: top3Items[0].item,
    confidence: top3Items[0].confidence,
    candidates: top3Items,
  };
}

/**
 * isAmbiguous(result) → true when multiple catalogue items share
 * the same alias (e.g. "tel" matches fortune AND saffola).
 */
export function isAmbiguous(result) {
  if (result.candidates.length < 2) return false;
  const diff = result.candidates[0].confidence - result.candidates[1].confidence;
  return diff < 0.15; // close scores → ambiguous
}
