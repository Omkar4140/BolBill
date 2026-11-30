/**
 * store.js — localStorage persistence for stock, prices, sales log,
 * udhaar ledger, remembered choices, and custom items.
 */
import { CATALOGUE } from './data/catalogue.js';

const STORAGE_KEY = 'bolbill_store_v1';

function buildDefaultStore() {
  const stock = {};
  const prices = {};
  for (const item of CATALOGUE) {
    stock[item.id] = item.stock;
    prices[item.id] = item.price;
  }
  return {
    stock,
    prices,
    salesLog: [],
    udhaarLedger: {},
    preferences: {},
    customItems: [],
  };
}

function getStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore storage access errors
  }
  return null;
}

export function loadStore() {
  const defaults = buildDefaultStore();
  const storage = getStorage();
  if (!storage) return defaults;

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) {
      storage.setItem(STORAGE_KEY, JSON.stringify(defaults));
      return defaults;
    }
    const parsed = JSON.parse(raw);
    return {
      stock: { ...defaults.stock, ...(parsed.stock || {}) },
      prices: { ...defaults.prices, ...(parsed.prices || {}) },
      salesLog: Array.isArray(parsed.salesLog) ? parsed.salesLog : [],
      udhaarLedger: parsed.udhaarLedger && typeof parsed.udhaarLedger === 'object' ? parsed.udhaarLedger : {},
      preferences: parsed.preferences && typeof parsed.preferences === 'object' ? parsed.preferences : {},
      customItems: Array.isArray(parsed.customItems) ? parsed.customItems : [],
    };
  } catch {
    return defaults;
  }
}

export function saveStore(store) {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota errors
  }
}

export function getCatalogueItems(store) {
  const all = [...CATALOGUE, ...(store.customItems || [])];
  return all.map((item) => ({
    ...item,
    stock: store.stock[item.id] ?? item.stock ?? 0,
    price: Object.prototype.hasOwnProperty.call(store.prices, item.id)
      ? store.prices[item.id]
      : item.price,
  }));
}

export function recordSale(store, { items, total, paymentMode = 'cash', customer = null, phone = null }) {
  const nextStock = { ...store.stock };
  for (const it of items) {
    const cur = nextStock[it.id] ?? 0;
    nextStock[it.id] = Math.max(0, Math.round((cur - it.qty) * 100) / 100);
  }

  const sale = {
    id: `bill-${Date.now()}`,
    timestamp: new Date().toISOString(),
    items: items.map((it) => ({ ...it })),
    total,
    paymentMode,
    customer,
    phone,
  };

  const nextUdhaar = { ...store.udhaarLedger };
  if (paymentMode === 'udhaar' && customer) {
    const key = customer.trim();
    nextUdhaar[key] = Math.round(((nextUdhaar[key] ?? 0) + total) * 100) / 100;
  }

  const next = {
    ...store,
    stock: nextStock,
    salesLog: [sale, ...store.salesLog],
    udhaarLedger: nextUdhaar,
  };
  saveStore(next);
  return { store: next, sale };
}

export function assignSalePayment(store, saleId, { paymentMode, customer = null, phone = null }) {
  const target = store.salesLog.find((s) => s.id === saleId);
  if (!target) return store;

  const nextSales = store.salesLog.map((s) =>
    s.id === saleId ? { ...s, paymentMode, customer, phone } : s
  );

  const nextUdhaar = { ...store.udhaarLedger };
  if (paymentMode === 'udhaar' && customer && target.paymentMode !== 'udhaar') {
    const key = customer.trim();
    nextUdhaar[key] = Math.round(((nextUdhaar[key] ?? 0) + target.total) * 100) / 100;
  }

  const next = {
    ...store,
    salesLog: nextSales,
    udhaarLedger: nextUdhaar,
  };
  saveStore(next);
  return next;
}

export function restockItem(store, itemId, qty) {
  const cur = store.stock[itemId] ?? 0;
  const next = {
    ...store,
    stock: {
      ...store.stock,
      [itemId]: Math.round((cur + qty) * 100) / 100,
    },
  };
  saveStore(next);
  return next;
}

export function updateItemPrice(store, itemId, price) {
  const next = {
    ...store,
    prices: {
      ...store.prices,
      [itemId]: price === null ? null : Number(price),
    },
  };
  saveStore(next);
  return next;
}

export function addCustomItemToStore(store, item) {
  const exists = store.customItems.some((c) => c.id === item.id);
  const nextCustom = exists ? store.customItems : [...store.customItems, item];
  const next = {
    ...store,
    customItems: nextCustom,
    stock: { ...store.stock, [item.id]: item.stock ?? 20 },
    prices: { ...store.prices, [item.id]: item.price },
  };
  saveStore(next);
  return next;
}

export function recordChoicePreference(store, itemId) {
  const next = {
    ...store,
    preferences: {
      ...store.preferences,
      [itemId]: (store.preferences[itemId] ?? 0) + 1,
    },
  };
  saveStore(next);
  return next;
}

export function getTodaySummary(store) {
  const today = new Date().toISOString().slice(0, 10);
  const todayBills = store.salesLog.filter((s) => (s.timestamp || '').startsWith(today));
  const totalSales = Math.round(todayBills.reduce((sum, s) => sum + (s.total || 0), 0) * 100) / 100;

  const itemTotals = new Map();
  for (const bill of todayBills) {
    for (const it of bill.items || []) {
      const prev = itemTotals.get(it.id) || { id: it.id, name: it.name, hindi: it.hindi, marathi: it.marathi, emoji: it.emoji, qty: 0, revenue: 0 };
      prev.qty = Math.round((prev.qty + (it.qty || 0)) * 100) / 100;
      prev.revenue = Math.round((prev.revenue + (it.subtotal || 0)) * 100) / 100;
      itemTotals.set(it.id, prev);
    }
  }

  const topItems = [...itemTotals.values()]
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
    .slice(0, 5);

  const lowStock = getCatalogueItems(store).filter((item) => item.stock < 5);

  const udhaarEntries = Object.entries(store.udhaarLedger)
    .filter(([, amount]) => amount > 0)
    .map(([customer, amount]) => ({ customer, amount }))
    .sort((a, b) => b.amount - a.amount);

  return {
    totalSales,
    billCount: todayBills.length,
    topItems,
    lowStock,
    udhaarEntries,
  };
}
