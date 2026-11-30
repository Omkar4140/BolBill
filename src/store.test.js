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
  loadSampleData,
  clearSampleData,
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

  it('loadSampleData adds 12 sales & 3 customers with repayments, and clearSampleData removes ONLY sample data', () => {
    let store = loadStore();

    // Create a real user sale & udhaar before loading sample data
    ({ store } = recordSale(store, {
      items: [{ id: 'atta', name: 'Atta', qty: 1, unit: 'kg', price: 45, subtotal: 45 }],
      total: 45,
      paymentMode: 'udhaar',
      customer: 'Mohan',
    }));
    ({ store } = recordSale(store, {
      items: [{ id: 'sugar', name: 'Sugar', qty: 2, unit: 'kg', price: 46, subtotal: 92 }],
      total: 92,
      paymentMode: 'udhaar',
      customer: 'Ramesh',
    }));

    const withSample = loadSampleData(store);
    assert.equal(withSample.sampleLoaded, true);
    assert.equal(withSample.salesLog.length, 14); // 2 real + 12 sample
    assert.equal(withSample.payments.length, 1);
    assert.equal(withSample.stock.atta, 3);
    assert.equal(withSample.stock.sugar, 2);
    assert.equal(withSample.shopProfile.shopName, 'श्री लक्ष्मी किराणा स्टोअर्स');
    assert.ok(withSample.shopProfile.address.length > 0);
    assert.ok(withSample.udhaarLedger.Ramesh > 92);
    assert.ok(withSample.udhaarLedger.Suresh > 0);
    assert.ok(withSample.udhaarLedger.Sunita > 0);
    assert.equal(withSample.udhaarLedger.Mohan, 45);

    const reset = clearSampleData(withSample);
    assert.equal(reset.sampleLoaded, false);
    assert.equal(reset.salesLog.length, 2);
    assert.equal(reset.payments.length, 0);
    assert.equal(reset.stock.atta, 19);
    assert.equal(reset.stock.sugar, 18);
    assert.equal(reset.shopProfile.shopName, 'My Kirana Store');
    assert.equal(reset.udhaarLedger.Mohan, 45);
    assert.equal(reset.udhaarLedger.Ramesh, 92);
    assert.equal(reset.udhaarLedger.Suresh, undefined);
    assert.equal(reset.udhaarLedger.Sunita, undefined);
  });
});
