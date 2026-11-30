/**
 * store.js — localStorage persistence for stock, prices, sales log,
 * udhaar ledger, remembered choices, and custom items.
 */
import { CATALOGUE } from './data/catalogue.js';

const STORAGE_KEY = 'bolbill_store_v1';

export const DEFAULT_SHOP_PROFILE = {
  shopName: 'My Kirana Store',
  ownerName: '',
  phone: '',
  address: '',
  gstin: '',
};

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
    payments: [],
    udhaarLedger: {},
    preferences: {},
    customItems: [],
    shopProfile: { ...DEFAULT_SHOP_PROFILE },
    sampleLoaded: false,
    sampleUdhaar: {},
    sampleBackup: null,
  };
}

function normalizeSalesLog(rawLog) {
  if (!Array.isArray(rawLog)) return [];
  return rawLog.map((s) => ({
    ...s,
    paymentMode: s?.paymentMode === 'udhaar' ? 'udhaar' : 'cash',
    customer: s?.customer ?? null,
    items: Array.isArray(s?.items) ? s.items : [],
    total: Number(s?.total) || 0,
    timestamp: s?.timestamp || new Date().toISOString(),
  }));
}

function normalizePayments(rawPayments) {
  if (!Array.isArray(rawPayments)) return [];
  return rawPayments
    .filter((p) => p && p.customer && Number(p.amount) > 0)
    .map((p) => ({
      ...p,
      customer: String(p.customer).trim(),
      amount: Number(p.amount),
      timestamp: p.timestamp || new Date().toISOString(),
    }));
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
      salesLog: normalizeSalesLog(parsed.salesLog),
      payments: normalizePayments(parsed.payments),
      udhaarLedger: parsed.udhaarLedger && typeof parsed.udhaarLedger === 'object' ? parsed.udhaarLedger : {},
      preferences: parsed.preferences && typeof parsed.preferences === 'object' ? parsed.preferences : {},
      customItems: Array.isArray(parsed.customItems) ? parsed.customItems : [],
      shopProfile: {
        ...DEFAULT_SHOP_PROFILE,
        ...(parsed.shopProfile && typeof parsed.shopProfile === 'object' ? parsed.shopProfile : {}),
      },
      sampleLoaded: Boolean(parsed.sampleLoaded),
      sampleUdhaar: parsed.sampleUdhaar && typeof parsed.sampleUdhaar === 'object' ? parsed.sampleUdhaar : {},
      sampleBackup: parsed.sampleBackup && typeof parsed.sampleBackup === 'object' ? parsed.sampleBackup : null,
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
  const alreadyCredited = target.paymentMode === 'udhaar' && Boolean(target.customer);
  if (paymentMode === 'udhaar' && customer && !alreadyCredited) {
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

export function updateShopProfile(store, profile) {
  const next = {
    ...store,
    shopProfile: {
      ...DEFAULT_SHOP_PROFILE,
      ...(store.shopProfile || {}),
      ...(profile || {}),
      shopName: (profile?.shopName || '').trim() || DEFAULT_SHOP_PROFILE.shopName,
    },
  };
  saveStore(next);
  return next;
}

/**
 * Returns up to 3 item names previously bought by this customer in salesLog,
 * preferring items not already in the current sale.
 */
export function getCustomerBuyAgain(store, customer, currentSaleId = null, currentItemIds = [], lang = 'hinglish') {
  const custKey = (customer || '').trim().toLowerCase();
  if (!custKey) return [];

  const currentSet = new Set(currentItemIds);
  const counts = new Map();

  for (const bill of store.salesLog || []) {
    if (currentSaleId && bill.id === currentSaleId) continue;
    if ((bill.customer || '').trim().toLowerCase() !== custKey) continue;
    for (const it of bill.items || []) {
      const label =
        lang === 'mr' ? (it.marathi || it.name)
          : lang === 'hi' ? (it.hindi || it.name)
            : it.name;
      if (!label) continue;
      const entry = counts.get(it.id) || { id: it.id, label, count: 0 };
      entry.count += 1;
      counts.set(it.id, entry);
    }
  }

  return [...counts.values()]
    .sort((a, b) => {
      const aInCurrent = currentSet.has(a.id) ? 1 : 0;
      const bInCurrent = currentSet.has(b.id) ? 1 : 0;
      return aInCurrent - bInCurrent || b.count - a.count;
    })
    .slice(0, 3)
    .map((x) => x.label);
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

export function findCustomerKey(udhaarLedger = {}, customerName) {
  const target = (customerName || '').trim();
  if (!target) return '';
  const lower = target.toLowerCase();
  const existing = Object.keys(udhaarLedger).find((k) => k.trim().toLowerCase() === lower);
  return existing || target;
}

/**
 * Record an udhaar repayment: adds { customer, amount, timestamp } to payments
 * and reduces the customer's balance in udhaarLedger (clamped at 0).
 */
export function recordUdhaarPayment(store, customer, amount, timestamp = new Date().toISOString()) {
  const amt = Math.round((Number(amount) || 0) * 100) / 100;
  const key = findCustomerKey(store.udhaarLedger, customer);
  if (!key || amt <= 0) {
    return { store, payment: null, remainingDue: 0, customerKey: key };
  }

  const prevDue = Number(store.udhaarLedger?.[key]) || 0;
  const remainingDue = Math.max(0, Math.round((prevDue - amt) * 100) / 100);

  const payment = {
    id: `pay-${Date.now()}`,
    customer: key,
    amount: amt,
    timestamp,
  };

  const next = {
    ...store,
    payments: [payment, ...(store.payments || [])],
    udhaarLedger: {
      ...store.udhaarLedger,
      [key]: remainingDue,
    },
  };
  saveStore(next);
  return { store: next, payment, remainingDue, customerKey: key };
}

/**
 * Build today's chronological cash book (cash sales + udhaar repayments) and totals.
 */
export function getCashBook(store, datePrefix = new Date().toISOString().slice(0, 10)) {
  const daySales = (store.salesLog || []).filter((s) => (s.timestamp || '').startsWith(datePrefix));
  const dayPayments = (store.payments || []).filter((p) => (p.timestamp || '').startsWith(datePrefix));

  const cashEvents = [];
  let udhaarGiven = 0;
  let totalSales = 0;

  for (const s of daySales) {
    const amt = Number(s.total) || 0;
    totalSales = Math.round((totalSales + amt) * 100) / 100;
    if (s.paymentMode === 'udhaar') {
      udhaarGiven = Math.round((udhaarGiven + amt) * 100) / 100;
    } else {
      cashEvents.push({
        id: s.id || `sale-${s.timestamp}`,
        timestamp: s.timestamp,
        kind: 'cash_sale',
        customer: s.customer || 'walk-in',
        amount: amt,
      });
    }
  }

  for (const p of dayPayments) {
    cashEvents.push({
      id: p.id || `pay-${p.timestamp}`,
      timestamp: p.timestamp,
      kind: 'repayment',
      customer: p.customer || 'walk-in',
      amount: Number(p.amount) || 0,
    });
  }

  cashEvents.sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));

  let running = 0;
  const entries = cashEvents.map((ev) => {
    running = Math.round((running + ev.amount) * 100) / 100;
    return { ...ev, runningTotal: running };
  });

  return {
    date: datePrefix,
    entries,
    cashIn: running,
    udhaarGiven,
    totalSales,
  };
}

export function getCustomerLedgerDetails(store, customerName) {
  const key = findCustomerKey(store.udhaarLedger, customerName);
  const lower = key.toLowerCase();
  const balance = Number(store.udhaarLedger?.[key]) || 0;

  const bills = (store.salesLog || [])
    .filter((s) => s.paymentMode === 'udhaar' && (s.customer || '').trim().toLowerCase() === lower);

  const repayments = (store.payments || [])
    .filter((p) => (p.customer || '').trim().toLowerCase() === lower);

  return { customer: key, balance, bills, repayments };
}

function csvCell(val) {
  const str = String(val ?? '');
  if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

export function cashBookToCsv(cashBook) {
  const header = 'Time,Type,Customer,Amount,Running Total';
  const rows = (cashBook?.entries || []).map((e) => {
    const time = e.timestamp ? new Date(e.timestamp).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '';
    const type = e.kind === 'repayment' ? 'Udhaar Repayment' : 'Cash Sale';
    return [time, type, e.customer, e.amount, e.runningTotal].map(csvCell).join(',');
  });
  return [header, ...rows].join('\n');
}

// ── Sample shop data (marked with isSample: true for clean removal) ──────────

function daysAgoIso(daysAgo, hour, minute) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
}

function makeSampleLine(id, qty) {
  const cat = CATALOGUE.find((c) => c.id === id) || CATALOGUE[0];
  return {
    id: cat.id,
    name: cat.english,
    hindi: cat.hindi,
    marathi: cat.marathi,
    emoji: cat.emoji,
    qty,
    unit: cat.unit,
    price: cat.price ?? 50,
    subtotal: Math.round(qty * (cat.price ?? 50) * 100) / 100,
  };
}

/**
 * Remove only sample sales, sample repayments, and sample udhaar deltas.
 * Preserves all real user sales, repayments, stock, prices, and shop profile.
 */
export function clearSampleData(store) {
  const realSales = (store.salesLog || []).filter((s) => !s.isSample);
  const realPayments = (store.payments || []).filter((p) => !p.isSample);
  const nextUdhaar = { ...(store.udhaarLedger || {}) };

  for (const [cust, sampleAmt] of Object.entries(store.sampleUdhaar || {})) {
    const cur = Number(nextUdhaar[cust]) || 0;
    const updated = Math.max(0, Math.round((cur - Number(sampleAmt || 0)) * 100) / 100);
    const hasRealActivity =
      realSales.some((s) => s.paymentMode === 'udhaar' && (s.customer || '').trim().toLowerCase() === cust.toLowerCase()) ||
      realPayments.some((p) => (p.customer || '').trim().toLowerCase() === cust.toLowerCase());
    if (updated === 0 && !hasRealActivity) {
      delete nextUdhaar[cust];
    } else {
      nextUdhaar[cust] = updated;
    }
  }

  const backup = store.sampleBackup;
  const nextStock = { ...(store.stock || {}) };
  if (backup?.stock) {
    for (const [id, prevVal] of Object.entries(backup.stock)) {
      nextStock[id] = prevVal;
    }
  }
  const nextProfile = backup?.shopProfile
    ? { ...DEFAULT_SHOP_PROFILE, ...backup.shopProfile }
    : (store.sampleLoaded ? { ...DEFAULT_SHOP_PROFILE } : store.shopProfile);

  const next = {
    ...store,
    stock: nextStock,
    shopProfile: nextProfile,
    salesLog: realSales,
    payments: realPayments,
    udhaarLedger: nextUdhaar,
    sampleLoaded: false,
    sampleUdhaar: {},
    sampleBackup: null,
  };
  saveStore(next);
  return next;
}

/**
 * Load demo/sample shop data:
 * - shop name & address in shopProfile
 * - 12 sales over the last 2 days (cash & udhaar)
 * - 3 udhaar customers with dues (Ramesh, Suresh, Sunita)
 * - 2 low-stock items (< 5)
 * - 1 udhaar repayment
 */
export function loadSampleData(store) {
  const base = clearSampleData(store);

  const specs = [
    // Today (6 sales: 4 cash, 2 udhaar)
    { days: 0, h: 4, m: 15, mode: 'cash', cust: null, lines: [['atta', 2], ['tel-fortune', 1], ['parle-g', 2]] },
    { days: 0, h: 5, m: 10, mode: 'udhaar', cust: 'Ramesh', lines: [['rice', 3], ['toor-dal', 1]] },
    { days: 0, h: 6, m: 25, mode: 'cash', cust: null, lines: [['maggi', 4], ['milk', 2], ['eggs', 1]] },
    { days: 0, h: 7, m: 40, mode: 'udhaar', cust: 'Sunita', lines: [['chai-patti', 0.5], ['sugar', 2]] },
    { days: 0, h: 9, m: 5, mode: 'cash', cust: null, lines: [['surf-excel', 1], ['lux-soap', 3]] },
    { days: 0, h: 10, m: 30, mode: 'cash', cust: null, lines: [['biscuit-goodday', 2], ['colgate', 1]] },
    // Yesterday (6 sales: 3 cash, 3 udhaar)
    { days: 1, h: 4, m: 30, mode: 'udhaar', cust: 'Suresh', lines: [['tel-saffola', 1], ['atta', 5]] },
    { days: 1, h: 6, m: 0, mode: 'cash', cust: null, lines: [['poha', 2], ['namak', 2]] },
    { days: 1, h: 8, m: 20, mode: 'udhaar', cust: 'Ramesh', lines: [['maggi', 6], ['parle-monaco', 2]] },
    { days: 1, h: 9, m: 45, mode: 'udhaar', cust: 'Sunita', lines: [['rice', 5], ['sugar', 1]] },
    { days: 1, h: 11, m: 15, mode: 'cash', cust: null, lines: [['besan', 1], ['haldi', 1]] },
    { days: 1, h: 12, m: 40, mode: 'udhaar', cust: 'Suresh', lines: [['chai-patti', 1], ['toor-dal', 2]] },
  ];

  const sampleSales = specs.map((sp, idx) => {
    const items = sp.lines.map(([id, qty]) => makeSampleLine(id, qty));
    const total = Math.round(items.reduce((sum, it) => sum + it.subtotal, 0) * 100) / 100;
    return {
      id: `sample-bill-${idx + 1}`,
      timestamp: daysAgoIso(sp.days, sp.h, sp.m),
      items,
      total,
      paymentMode: sp.mode,
      customer: sp.cust,
      phone: null,
      isSample: true,
    };
  });

  // 1 udhaar repayment
  const samplePayments = [
    { id: 'sample-pay-1', customer: 'Ramesh', amount: 200, timestamp: daysAgoIso(0, 8, 10), isSample: true },
  ];

  const sampleUdhaar = {};
  for (const s of sampleSales) {
    if (s.paymentMode === 'udhaar' && s.customer) {
      sampleUdhaar[s.customer] = Math.round(((sampleUdhaar[s.customer] ?? 0) + s.total) * 100) / 100;
    }
  }
  for (const p of samplePayments) {
    sampleUdhaar[p.customer] = Math.max(0, Math.round(((sampleUdhaar[p.customer] ?? 0) - p.amount) * 100) / 100);
  }

  const nextUdhaar = { ...(base.udhaarLedger || {}) };
  for (const [cust, amt] of Object.entries(sampleUdhaar)) {
    nextUdhaar[cust] = Math.round(((nextUdhaar[cust] ?? 0) + amt) * 100) / 100;
  }

  const nextSales = [...sampleSales, ...(base.salesLog || [])]
    .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
  const nextPayments = [...samplePayments, ...(base.payments || [])]
    .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));

  const sampleBackup = {
    shopProfile: { ...(base.shopProfile || DEFAULT_SHOP_PROFILE) },
    stock: {
      atta: base.stock?.atta ?? 20,
      sugar: base.stock?.sugar ?? 20,
    },
  };

  const next = {
    ...base,
    stock: {
      ...(base.stock || {}),
      atta: 3,
      sugar: 2,
    },
    shopProfile: {
      ...(base.shopProfile || DEFAULT_SHOP_PROFILE),
      shopName: 'श्री लक्ष्मी किराणा स्टोअर्स',
      address: 'गांधी चौक, मुख्य बाजार, पुणे',
    },
    salesLog: nextSales,
    payments: nextPayments,
    udhaarLedger: nextUdhaar,
    sampleLoaded: true,
    sampleUdhaar,
    sampleBackup,
  };
  saveStore(next);
  return next;
}

export const loadDemoData = loadSampleData;
export const clearDemoData = clearSampleData;
