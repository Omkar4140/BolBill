/**
 * receipt.test.js — node:test tests for src/logic/receipt.js
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { encodeReceipt, decodeReceipt, buildReceiptObject, buildShareMessage } from './receipt.js';

describe('receipt encode/decode', () => {
  it('round-trips a compact receipt object cleanly', () => {
    const receipt = {
      v: 1,
      sn: 'My Kirana Store',
      sa: 'MG Road, Pune',
      sp: '9876543210',
      sg: '27ABCDE1234F1Z5',
      dt: '2026-11-30T12:00:00.000Z',
      bn: 'bill-101',
      cn: 'Ramesh',
      ln: 'hinglish',
      it: [
        { e: 'Atta', l: 'आटा', q: 2, u: 'kg', p: 45, t: 90 },
        { e: 'Parle-G', l: 'पारले-जी', q: 2, u: 'packet', p: 10, t: 20 },
      ],
      tot: 110,
      pm: 'udhaar',
      ba: ['Fortune Tel', 'Chai Patti'],
    };

    const encoded = encodeReceipt(receipt);
    assert.ok(!encoded.includes('+'));
    assert.ok(!encoded.includes('/'));
    assert.ok(!encoded.includes('='));

    const decoded = decodeReceipt(encoded);
    assert.deepEqual(decoded, receipt);
  });

  it('preserves Devanagari text in shop name, customer, items, and buy-again list', () => {
    const receipt = buildReceiptObject({
      sale: {
        id: 'bill-202',
        timestamp: '2026-11-30T12:30:00.000Z',
        total: 160,
        paymentMode: 'cash',
        items: [
          { name: 'Atta', hindi: 'आटा', marathi: 'गव्हाचे पीठ', qty: 2, unit: 'kg', price: 45, subtotal: 90 },
          { name: 'Sugar', hindi: 'चीनी', marathi: 'साखर', qty: 1, unit: 'kg', price: 46, subtotal: 46 },
        ],
      },
      shopProfile: {
        shopName: 'लक्ष्मी किराणा स्टोअर्स',
        address: 'शिवाजी चौक, नाशिक',
      },
      customer: 'सुरेश पाटील',
      lang: 'mr',
      buyAgain: ['गूळ', 'चहा पावडर', 'मैगी'],
    });

    const encoded = encodeReceipt(receipt);
    const decoded = decodeReceipt(encoded);
    assert.equal(decoded.sn, 'लक्ष्मी किराणा स्टोअर्स');
    assert.equal(decoded.cn, 'सुरेश पाटील');
    assert.equal(decoded.it[0].l, 'गव्हाचे पीठ');
    assert.deepEqual(decoded.ba, ['गूळ', 'चहा पावडर', 'मैगी']);
  });

  it('length guard drops buy-again first, then shortens names to stay under limit', () => {
    const manyItems = Array.from({ length: 28 }, (_, i) => ({
      e: `Super Long Branded Kirana Product Name Number ${i + 1}`,
      l: `किराणा दुकान का बहुत लंबा सामान नाम क्रमांक ${i + 1}`,
      q: 2,
      u: 'packet',
      p: 25,
      t: 50,
    }));

    const hugeReceipt = {
      v: 1,
      sn: 'My Kirana Store',
      sa: 'Long Shop Address Near Main Market Road, Ward 5',
      dt: '2026-11-30T12:30:00.000Z',
      bn: 'bill-999',
      ln: 'hi',
      it: manyItems,
      tot: 1400,
      pm: 'cash',
      ba: ['Extra Long Buy Again Suggestion One', 'Extra Long Buy Again Suggestion Two'],
    };

    const fullEncoded = encodeReceipt(hugeReceipt, { maxLength: 99999 });
    assert.ok(fullEncoded.length > 1740);

    // Trigger dropping buy-again first
    const medLimit = fullEncoded.length - 40;
    const droppedBuyAgain = decodeReceipt(encodeReceipt(hugeReceipt, { maxLength: medLimit }));
    assert.deepEqual(droppedBuyAgain.ba, []);
    assert.equal(droppedBuyAgain.it[0].e, manyItems[0].e);

    // Trigger strict 1740 limit -> drops buy-again AND shortens item names
    const strictEncoded = encodeReceipt(hugeReceipt, { maxLength: 1740 });
    assert.ok(strictEncoded.length <= 1740, `Expected <= 1740, got ${strictEncoded.length}`);
    const strictDecoded = decodeReceipt(strictEncoded);
    assert.deepEqual(strictDecoded.ba, []);
    assert.ok(strictDecoded.it[0].e.length < manyItems[0].e.length);
  });

  it('returns null for invalid or empty strings', () => {
    assert.equal(decodeReceipt(''), null);
    assert.equal(decodeReceipt('not-valid-base64!!!'), null);
  });

  it('buildShareMessage embeds #/r/ link, shop name, total, greeting, and buy-again items', () => {
    const sale = {
      id: 'bill-555',
      total: 210,
      items: [{ name: 'Atta', hindi: 'आटा', qty: 2, unit: 'kg', price: 45, subtotal: 90 }],
    };
    const msg = buildShareMessage(sale, 'Ramesh', {
      origin: 'https://bolbill.example',
      lang: 'hi',
      shopProfile: { shopName: 'राम किराना' },
      buyAgain: ['चाय पत्ती', 'मैगी'],
    });
    assert.ok(msg.includes('https://bolbill.example/#/r/'));
    assert.ok(msg.includes('राम किराना'));
    assert.ok(msg.includes('₹210'));
    assert.ok(msg.includes('Ramesh'));
    assert.ok(msg.includes('चाय पत्ती'));
  });
});
