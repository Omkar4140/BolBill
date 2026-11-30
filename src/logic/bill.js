/**
 * bill.js — reducer for the current bill state (no browser APIs).
 *
 * State shape:
 * {
 *   items: Array<{
 *     id: string,          // catalogue item id
 *     name: string,        // display name
 *     qty: number,
 *     unit: string,
 *     price: number,       // per-unit price (Rs)
 *     subtotal: number,
 *   }>,
 *   total: number,
 *   bigNumberFlag: boolean,  // qty > 20 OR total > 1000
 * }
 */

export const INITIAL_BILL = { items: [], total: 0, bigNumberFlag: false };

function calcTotal(items) {
  return items.reduce((sum, it) => sum + it.subtotal, 0);
}

function calcSubtotal(qty, price) {
  return Math.round(qty * price * 100) / 100;
}

function isBigNumber(qty, total) {
  return qty > 20 || total > 1000;
}

/**
 * addItem(state, entry) → newState
 *
 * entry: { id, name, qty, unit, price }
 * If the item already exists, qty is added.
 */
export function addItem(state, entry) {
  const existing = state.items.find((it) => it.id === entry.id);
  let items;

  if (existing) {
    const newQty = existing.qty + entry.qty;
    items = state.items.map((it) =>
      it.id === entry.id
        ? { ...it, qty: newQty, subtotal: calcSubtotal(newQty, it.price) }
        : it
    );
  } else {
    const subtotal = calcSubtotal(entry.qty, entry.price);
    items = [...state.items, { ...entry, subtotal }];
  }

  const total = calcTotal(items);
  const lastQty = items.find((it) => it.id === entry.id)?.qty ?? entry.qty;
  return { items, total, bigNumberFlag: isBigNumber(lastQty, total) };
}

/**
 * removeItem(state, itemId) → newState
 */
export function removeItem(state, itemId) {
  const items = state.items.filter((it) => it.id !== itemId);
  const total = calcTotal(items);
  return { items, total, bigNumberFlag: false };
}

/**
 * setQty(state, itemId, qty) → newState
 */
export function setQty(state, itemId, qty) {
  const items = state.items.map((it) =>
    it.id === itemId
      ? { ...it, qty, subtotal: calcSubtotal(qty, it.price) }
      : it
  );
  const total = calcTotal(items);
  return { items, total, bigNumberFlag: isBigNumber(qty, total) };
}

/**
 * replaceItem(state, oldItemId, newEntry) → newState
 * Swaps the old item with a new entry keeping the same position.
 */
export function replaceItem(state, oldItemId, newEntry) {
  const subtotal = calcSubtotal(newEntry.qty, newEntry.price);
  const items = state.items.map((it) =>
    it.id === oldItemId ? { ...newEntry, subtotal } : it
  );
  const total = calcTotal(items);
  return { items, total, bigNumberFlag: isBigNumber(newEntry.qty, total) };
}

/**
 * applyFix(state, fix, catalogue) → newState | null
 *
 * fix: { action: 'add'|'remove'|'set_qty'|'replace', target, replace_with, qty }
 * "target" and "replace_with" are catalogue item ids.
 * Returns null when the target item is not in the current bill.
 */
export function applyFix(state, fix, catalogue) {
  const findById = (id) => catalogue.find((c) => c.id === id);

  switch (fix.action) {
    case 'add': {
      const catItem = findById(fix.target);
      if (!catItem) return null;
      const qty = fix.qty ?? 1;
      return addItem(state, {
        id: catItem.id,
        name: catItem.english,
        qty,
        unit: catItem.unit,
        price: catItem.price,
      });
    }
    case 'remove': {
      return removeItem(state, fix.target);
    }
    case 'set_qty': {
      if (!state.items.find((it) => it.id === fix.target)) return null;
      return setQty(state, fix.target, fix.qty);
    }
    case 'replace': {
      const newCatItem = findById(fix.replace_with);
      if (!newCatItem) return null;
      const oldItem = state.items.find((it) => it.id === fix.target);
      if (!oldItem) return null;
      return replaceItem(state, fix.target, {
        id: newCatItem.id,
        name: newCatItem.english,
        qty: oldItem.qty,
        unit: newCatItem.unit,
        price: newCatItem.price,
      });
    }
    default:
      return null;
  }
}

/**
 * checkStock(state, catalogue) → Array<{ id, name, available, needed }>
 * Returns items whose required quantity exceeds available stock.
 */
export function checkStock(state, catalogue) {
  const warnings = [];
  for (const billItem of state.items) {
    const catItem = catalogue.find((c) => c.id === billItem.id);
    if (catItem && billItem.qty > catItem.stock) {
      warnings.push({
        id: billItem.id,
        name: billItem.name,
        available: catItem.stock,
        needed: billItem.qty,
      });
    }
  }
  return warnings;
}
