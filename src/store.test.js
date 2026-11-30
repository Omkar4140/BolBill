/**
 * store.test.js — node:test unit tests for store migration, cash book, and udhaar repayments.
 */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  loadStore,
  recordSale,
  recordUdhaarPayment,
  getCashBook,
  getCustomerLedgerDetails,
  cashBookToCsv,
} from './store.js';

describe('store cash book & udhaar ledger maths', () => {
  const origWindow = globalThis.window;

  beforeEach(() => {
    const ls = new Map();
    globalThis.window = {
      localStorage: {
        getItem: (k) => (ls.has(k) ? ls.get(k) : null),
        setItem: (k, v) => ls.set(k, String(v)),
      },
    };
  });

  afterEach(() => {
    globalThis.window = origWindow;
  });

  it('migrates legacy localStorage data without payments array or paymentMode', () => {
    const legacy = {
      salesLog: [{ id: 'old-1', total: 120, items: [], timestamp: '2026-11-30T08:00:00.000Z' }],
      udhaarLedger: { Ramesh: 350 },
    };
    globalThis.window.localStorage.setItem('bolbill_store_v1', JSON.stringify(legacy));

    const migrated = loadStore();
    assert.deepEqual(migrated.payments, []);
    assert.equal(migrated.salesLog[0].paymentMode, 'cash');
    assert.equal(migrated.udhaarLedger.Ramesh, 350);
  });

  it('tracks cash sales, udhaar sales, repayments, running totals, and CSV export', () => {
    const today = new Date().toISOString().slice(0, 10);
    let store = loadStore();

    // Cash sale: ₹160 (walk-in)
    ({ store } = recordSale(store, {
      items: [{ id: 'atta', name: 'Atta', qty: 2, unit: 'kg', price: 45, subtotal: 90 }],
      total: 160,
      paymentMode: 'cash',
    }));

    // Udhaar sale to Ramesh: ₹350
    ({ store } = recordSale(store, {
      items: [{ id: 'rice', name: 'Rice', qty: 5, unit: 'kg', price: 70, subtotal: 350 }],
      total: 350,
      paymentMode: 'udhaar',
      customer: 'Ramesh',
    }));

    assert.equal(store.udhaarLedger.Ramesh, 350);

    // Repayment from Ramesh: ₹200 (case-insensitive key match)
    const payRes = recordUdhaarPayment(store, 'ramesh', 200, `${today}T18:00:00.000Z`);
    store = payRes.store;
    assert.equal(payRes.remainingDue, 150);
    assert.equal(store.udhaarLedger.Ramesh, 150);
    assert.equal(store.payments.length, 1);

    const cb = getCashBook(store, today);
    assert.equal(cb.cashIn, 360);      // 160 cash + 200 repayment
    assert.equal(cb.udhaarGiven, 350); // 350 udhaar
    assert.equal(cb.totalSales, 510);  // 160 + 350
    assert.equal(cb.entries.length, 2);
    assert.equal(cb.entries[0].customer, 'walk-in');
    assert.equal(cb.entries[1].runningTotal, 360);

    const details = getCustomerLedgerDetails(store, 'Ramesh');
    assert.equal(details.balance, 150);
    assert.equal(details.bills.length, 1);
    assert.equal(details.repayments.length, 1);

    const csv = cashBookToCsv(cb);
    assert.ok(csv.startsWith('Time,Type,Customer,Amount,Running Total'));
    assert.ok(csv.includes('walk-in,160,160'));
    assert.ok(csv.includes('Ramesh,200,360'));
  });
});
