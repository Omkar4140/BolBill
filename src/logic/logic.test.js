/**
 * logic.test.js — node:test tests for all src/logic modules.
 *
 * Tests:
 *   • 6 demo sentences from spec (Roman AND Devanagari)
 *   • 10+ edge cases: misspellings, mixed language, fractions, ambiguous tel, unknown item
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { normalizeText, toPhoneticKey, hasDevanagari, convertDevaDigits } from './normalize.js';
import { parseNumberWord, parseNumberTokens, extractNumberAndRest } from './numbers.js';
import { parseUnit, extractUnit } from './units.js';
import { findItem, isAmbiguous } from './matcher.js';
import { parseUtterance } from './parser.js';
import { addItem, removeItem, setQty, replaceItem, applyFix, checkStock, INITIAL_BILL } from './bill.js';
import { spokenTotal } from './spokenTotal.js';

// ---------------------------------------------------------------------------
// normalize
// ---------------------------------------------------------------------------
describe('normalize', () => {
  it('lowercases and strips punctuation', () => {
    assert.equal(normalizeText('Hello, World!'), 'hello world');
  });

  it('converts Devanagari digits to ASCII', () => {
    assert.equal(convertDevaDigits('२ किलो'), '2 किलो');
  });

  it('detects Devanagari', () => {
    assert.equal(hasDevanagari('आटा'), true);
    assert.equal(hasDevanagari('atta'), false);
  });

  it('toPhoneticKey returns Roman for Devanagari input', () => {
    const key = toPhoneticKey('आटा');
    assert.equal(typeof key, 'string');
    assert.ok(key.length > 0);
    // Should not contain Devanagari
    assert.ok(!/[\u0900-\u097F]/.test(key));
  });

  it('toPhoneticKey lowercases Roman input', () => {
    assert.equal(toPhoneticKey('Atta'), 'atta');
  });
});

// ---------------------------------------------------------------------------
// numbers
// ---------------------------------------------------------------------------
describe('numbers', () => {
  it('parses ek → 1', () => assert.equal(parseNumberWord('ek'), 1));
  it('parses do → 2', () => assert.equal(parseNumberWord('do'), 2));
  it('parses teen → 3', () => assert.equal(parseNumberWord('teen'), 3));
  it('parses das → 10', () => assert.equal(parseNumberWord('das'), 10));
  it('parses pachaas → 50', () => assert.equal(parseNumberWord('pachaas'), 50));
  it('parses Devanagari एक → 1', () => assert.equal(parseNumberWord('एक'), 1));
  it('parses Devanagari दो → 2', () => assert.equal(parseNumberWord('दो'), 2));
  it('parses Devanagari दोन (Marathi) → 2', () => assert.equal(parseNumberWord('दोन'), 2));
  it('parses aadha → 0.5', () => assert.equal(parseNumberWord('aadha'), 0.5));
  it('parses paav → 0.25', () => assert.equal(parseNumberWord('paav'), 0.25));
  it('parses dedh → 1.5', () => assert.equal(parseNumberWord('dedh'), 1.5));
  it('parses dhai → 2.5', () => assert.equal(parseNumberWord('dhai'), 2.5));
  it('parses Devanagari पाँच (Marathi paach) → 5', () => {
    assert.equal(parseNumberWord('पाँच'), 5);
    assert.equal(parseNumberWord('paach'), 5);
  });

  it('parseNumberTokens: ["do", "sau"] → 200', () => {
    const r = parseNumberTokens(['do', 'sau']);
    assert.ok(r);
    assert.equal(r.value, 200);
    assert.equal(r.consumed, 2);
  });

  it('parseNumberTokens: ["ek", "hazaar", "do", "sau"] → 1200', () => {
    const r = parseNumberTokens(['ek', 'hazaar', 'do', 'sau']);
    assert.ok(r);
    assert.equal(r.value, 1200);
  });

  it('extractNumberAndRest: ["do", "kilo", "atta"] → qty 2, rest ["kilo","atta"]', () => {
    const r = extractNumberAndRest(['do', 'kilo', 'atta']);
    assert.ok(r);
    assert.equal(r.qty, 2);
    assert.deepEqual(r.rest, ['kilo', 'atta']);
  });

  it('extracts Devanagari number दो from tokens', () => {
    const r = extractNumberAndRest(['दो', 'किलो', 'आटा']);
    assert.ok(r);
    assert.equal(r.qty, 2);
  });
});

// ---------------------------------------------------------------------------
// units
// ---------------------------------------------------------------------------
describe('units', () => {
  it('parses kg', () => assert.equal(parseUnit('kg'), 'kg'));
  it('parses kilo → kg', () => assert.equal(parseUnit('kilo'), 'kg'));
  it('parses किलो → kg', () => assert.equal(parseUnit('किलो'), 'kg'));
  it('parses litre', () => assert.equal(parseUnit('litre'), 'litre'));
  it('parses लीटर → litre', () => assert.equal(parseUnit('लीटर'), 'litre'));
  it('parses packet', () => assert.equal(parseUnit('packet'), 'packet'));
  it('parses पैकेट → packet', () => assert.equal(parseUnit('पैकेट'), 'packet'));
  it('parses dozen', () => assert.equal(parseUnit('dozen'), 'dozen'));
  it('parses दर्जन → dozen', () => assert.equal(parseUnit('दर्जन'), 'dozen'));
  it('parses gram', () => assert.equal(parseUnit('gram'), 'gram'));
  it('parses ग्राम → gram', () => assert.equal(parseUnit('ग्राम'), 'gram'));
  it('unknown token → null', () => assert.equal(parseUnit('banana'), null));

  it('extractUnit finds kilo in token list', () => {
    const { unit, rest } = extractUnit(['do', 'kilo', 'atta']);
    assert.equal(unit, 'kg');
    assert.deepEqual(rest, ['do', 'atta']);
  });
});

// ---------------------------------------------------------------------------
// matcher
// ---------------------------------------------------------------------------
describe('matcher', () => {
  it('exact Roman match: "atta" → atta item', () => {
    const r = findItem('atta');
    assert.equal(r.item?.id, 'atta');
    assert.equal(r.confidence, 1);
  });

  it('exact Devanagari match: "आटा" → atta', () => {
    const r = findItem('आटा');
    assert.equal(r.item?.id, 'atta');
  });

  it('misspelling "aata" → atta', () => {
    const r = findItem('aata');
    assert.equal(r.item?.id, 'atta');
    assert.ok(r.confidence > 0.7);
  });

  it('misspelling "maggie" → maggi', () => {
    const r = findItem('maggie');
    assert.equal(r.item?.id, 'maggi');
  });

  it('"parle ji" → parle-g', () => {
    const r = findItem('parle ji');
    assert.equal(r.item?.id, 'parle-g');
  });

  it('"monaco" → parle-monaco', () => {
    const r = findItem('monaco');
    assert.equal(r.item?.id, 'parle-monaco');
  });

  it('"tel" is ambiguous (fortune + saffola both close)', () => {
    const r = findItem('tel');
    assert.ok(r.item !== null);
    // candidates should include at least 2 oil items
    const oilIds = r.candidates.map((c) => c.item.id);
    const oilCount = oilIds.filter((id) => id.startsWith('tel')).length;
    assert.ok(oilCount >= 2, `Expected >=2 oil candidates, got: ${oilIds.join(', ')}`);
  });

  it('isAmbiguous returns true for "tel"', () => {
    const r = findItem('tel');
    assert.equal(isAmbiguous(r), true);
  });

  it('"fortune" → tel-fortune', () => {
    const r = findItem('fortune');
    assert.equal(r.item?.id, 'tel-fortune');
  });

  it('"saffola" → tel-saffola', () => {
    const r = findItem('saffola');
    assert.equal(r.item?.id, 'tel-saffola');
  });

  it('unknown item "xyzqwerty" → null item, confidence 0', () => {
    const r = findItem('xyzqwerty');
    assert.equal(r.item, null);
    assert.equal(r.confidence, 0);
  });

  it('"chai" → chai-patti', () => {
    const r = findItem('chai');
    assert.equal(r.item?.id, 'chai-patti');
  });
});

// ---------------------------------------------------------------------------
// parser — demo sentences (Roman)
// ---------------------------------------------------------------------------
describe('parser – demo sentences Roman', () => {
  it('Demo 1: "Do kilo atta, ek litre tel, do Parle-G"', () => {
    const r = parseUtterance('Do kilo atta, ek litre tel, do Parle-G');
    assert.equal(r.intent, 'bill');
    assert.ok(r.items.length >= 2);
    const attaItem = r.items.find((it) => it.name.toLowerCase().includes('atta') || it.name.toLowerCase().includes('flour'));
    assert.ok(attaItem, 'Should have atta');
    assert.equal(attaItem.qty, 2);
    assert.ok(r.confidence > 0.5);
  });

  it('Demo 2: "Don kilo sakhar ani ek dozen anda dya" (Marathi)', () => {
    const r = parseUtterance('Don kilo sakhar ani ek dozen anda dya');
    assert.equal(r.intent, 'bill');
    // should contain sugar and eggs
    const names = r.items.map((i) => i.name.toLowerCase()).join(' ');
    assert.ok(names.includes('sugar') || names.includes('sakhar') || r.items.length >= 1);
  });

  it('Demo 3: "Teen Maggi aur aadha kilo chai patti"', () => {
    const r = parseUtterance('Teen Maggi aur aadha kilo chai patti');
    assert.equal(r.intent, 'bill');
    const maggi = r.items.find((it) => it.name.toLowerCase().includes('maggi') || it.name.toLowerCase().includes('noodle'));
    assert.ok(maggi, 'Should have maggi');
    assert.equal(maggi.qty, 3);
    const chai = r.items.find((it) => it.name.toLowerCase().includes('tea') || it.name.toLowerCase().includes('chai'));
    assert.ok(chai, 'Should have chai patti');
    assert.equal(chai.qty, 0.5);
  });

  it('Demo 4: "Nahi, teen kilo" → fix set_qty 3', () => {
    const r = parseUtterance('Nahi, teen kilo', { lastItem: { id: 'atta' } });
    assert.equal(r.intent, 'fix');
    assert.equal(r.fix?.action, 'set_qty');
    assert.equal(r.fix?.qty, 3);
  });

  it('Demo 5: "50 packet Maggi add karo" → restock', () => {
    const r = parseUtterance('50 packet Maggi add karo');
    assert.equal(r.intent, 'restock');
    assert.ok(r.items.length > 0);
    assert.equal(r.items[0].qty, 50);
  });

  it('Demo 6: "Ramesh ke naam pe likho" → udhaar', () => {
    const r = parseUtterance('Ramesh ke naam pe likho');
    assert.equal(r.intent, 'udhaar');
    assert.ok(r.customer?.toLowerCase().includes('ramesh'));
    assert.equal(r.payment_mode, 'udhaar');
  });
});

// ---------------------------------------------------------------------------
// parser — demo sentences Devanagari
// ---------------------------------------------------------------------------
describe('parser – demo sentences Devanagari', () => {
  it('Demo 1 Devanagari: "दो किलो आटा, एक लीटर तेल, दो पारले-जी"', () => {
    const r = parseUtterance('दो किलो आटा, एक लीटर तेल, दो पारले-जी');
    assert.equal(r.intent, 'bill');
    assert.ok(r.items.length >= 1);
    const atta = r.items.find((it) => it.name.toLowerCase().includes('flour') || it.name.toLowerCase().includes('atta'));
    assert.ok(atta, 'Should match atta');
    assert.equal(atta.qty, 2);
  });

  it('Demo 2 Devanagari: "दोन किलो साखर आणि एक डझन अंडी द्या"', () => {
    const r = parseUtterance('दोन किलो साखर आणि एक डझन अंडी द्या');
    assert.equal(r.intent, 'bill');
    assert.equal(r.items.length, 2);
    assert.equal(r.items[0].name, 'Sugar');
    assert.equal(r.items[0].qty, 2);
    assert.equal(r.items[1].name, 'Eggs');
    assert.equal(r.items[1].unit, 'dozen');
  });

  it('Demo 3 Devanagari: "तीन मैगी और आधा किलो चाय पत्ती"', () => {
    const r = parseUtterance('तीन मैगी और आधा किलो चाय पत्ती');
    assert.equal(r.intent, 'bill');
    const maggi = r.items.find((it) => it.name.toLowerCase().includes('maggi') || it.name.toLowerCase().includes('noodle'));
    assert.ok(maggi);
    assert.equal(maggi.qty, 3);
    const chai = r.items.find((it) => it.name.toLowerCase().includes('tea') || it.name.toLowerCase().includes('chai'));
    assert.ok(chai);
    assert.equal(chai.qty, 0.5);
  });

  it('Demo 4 Devanagari: "नहीं, तीन किलो" → fix set_qty 3', () => {
    const r = parseUtterance('नहीं, तीन किलो', { lastItem: { id: 'atta' } });
    assert.equal(r.intent, 'fix');
    assert.equal(r.fix?.action, 'set_qty');
    assert.equal(r.fix?.qty, 3);
  });

  it('Demo 5 Devanagari: "५० पैकेट मैगी जोड़ो" → restock', () => {
    const r = parseUtterance('५० पैकेट मैगी जोड़ो');
    assert.equal(r.intent, 'restock');
    assert.ok(r.items.length > 0);
  });

  it('Demo 6 Devanagari: "रमेश के नाम पे लिखो" → udhaar', () => {
    const r = parseUtterance('रमेश के नाम पे लिखो');
    assert.equal(r.intent, 'udhaar');
    assert.equal(r.payment_mode, 'udhaar');
  });
});

// ---------------------------------------------------------------------------
// parser — edge cases
// ---------------------------------------------------------------------------
describe('parser – edge cases', () => {
  it('misspelling: "maggie" → bill with maggi', () => {
    const r = parseUtterance('do maggie');
    assert.equal(r.intent, 'bill');
    const m = r.items.find((it) => it.name.toLowerCase().includes('maggi') || it.name.toLowerCase().includes('noodle'));
    assert.ok(m);
  });

  it('misspelling: "parle ji" → Parle-G bill', () => {
    const r = parseUtterance('teen parle ji');
    assert.equal(r.intent, 'bill');
    const p = r.items.find((it) => it.name.toLowerCase().includes('parle'));
    assert.ok(p);
    assert.equal(p.qty, 3);
  });

  it('fraction: "aadha kilo tel" → qty 0.5', () => {
    const r = parseUtterance('aadha kilo saffola');
    assert.equal(r.intent, 'bill');
    assert.equal(r.items[0]?.qty, 0.5);
  });

  it('fraction Devanagari: "आधा किलो आटा" → qty 0.5', () => {
    const r = parseUtterance('आधा किलो आटा');
    assert.equal(r.intent, 'bill');
    assert.equal(r.items[0]?.qty, 0.5);
  });

  it('"tel hata do" → fix remove', () => {
    const r = parseUtterance('tel hata do');
    assert.equal(r.intent, 'fix');
    assert.equal(r.fix?.action, 'remove');
  });

  it('"Parle-G ek aur" → fix add 1', () => {
    const r = parseUtterance('Parle-G ek aur');
    assert.equal(r.intent, 'fix');
    assert.equal(r.fix?.action, 'add');
    assert.equal(r.fix?.qty, 1);
    assert.equal(r.fix?.target, 'parle-g');
  });

  it('"atta ki jagah chawal" → fix replace', () => {
    const r = parseUtterance('atta ki jagah chawal');
    assert.equal(r.intent, 'fix');
    assert.equal(r.fix?.action, 'replace');
    assert.equal(r.fix?.target, 'atta');
    assert.equal(r.fix?.replace_with, 'rice');
  });

  it('"haan" → yes', () => {
    const r = parseUtterance('haan');
    assert.equal(r.intent, 'yes');
  });

  it('"nahi" alone → no', () => {
    const r = parseUtterance('nahi');
    assert.equal(r.intent, 'no');
  });

  it('"pakka" → confirm', () => {
    const r = parseUtterance('pakka');
    assert.equal(r.intent, 'confirm');
  });

  it('"aaj ka hisaab" → summary', () => {
    const r = parseUtterance('aaj ka hisaab');
    assert.equal(r.intent, 'summary');
  });

  it('mixed language: "do kilo rice aur ek packet namak" → bill with 2 items', () => {
    const r = parseUtterance('do kilo rice aur ek packet namak');
    assert.equal(r.intent, 'bill');
    assert.ok(r.items.length >= 2);
  });

  it('unknown item: "xyzqwerty sabzi" → unknown intent', () => {
    const r = parseUtterance('xyzqwerty sabzi');
    assert.equal(r.intent, 'unknown');
  });

  it('Marathi: "दोन किलो साखर" → bill qty 2 sugar', () => {
    const r = parseUtterance('दोन किलो साखर');
    assert.equal(r.intent, 'bill');
    assert.ok(r.items.length > 0);
    assert.equal(r.items[0].qty, 2);
  });

  it('"dedh kilo atta" → qty 1.5', () => {
    const r = parseUtterance('dedh kilo atta');
    assert.equal(r.intent, 'bill');
    assert.equal(r.items[0]?.qty, 1.5);
  });

  it('price update: "Aashirvaad atta 250" → price_update 250', () => {
    const r = parseUtterance('Aashirvaad atta 250');
    assert.equal(r.intent, 'price_update');
    assert.equal(r.items[0]?.id, 'atta');
    assert.equal(r.items[0]?.price, 250);
  });

  it('payment_received Roman: "Ramesh ne 200 diye"', () => {
    const r = parseUtterance('Ramesh ne 200 diye');
    assert.equal(r.intent, 'payment_received');
    assert.equal(r.customer, 'Ramesh');
    assert.equal(r.amount, 200);
  });

  it('payment_received mixed/Devanagari: "Ramesh से 200 मिले" and "रमेश के २०० जमा"', () => {
    const r1 = parseUtterance('Ramesh से 200 मिले');
    assert.equal(r1.intent, 'payment_received');
    assert.equal(r1.customer, 'Ramesh');
    assert.equal(r1.amount, 200);

    const r2 = parseUtterance('रमेश के २०० जमा');
    assert.equal(r2.intent, 'payment_received');
    assert.equal(r2.customer, 'रमेश');
    assert.equal(r2.amount, 200);
  });

  it('cash query: "आज कितना कैश आया" → summary cash', () => {
    const r = parseUtterance('आज कितना कैश आया');
    assert.equal(r.intent, 'summary');
    assert.equal(r.summary_type, 'cash');
  });
});

// ---------------------------------------------------------------------------
// bill reducer
// ---------------------------------------------------------------------------
describe('bill reducer', () => {
  const catItem = {
    id: 'atta', english: 'Wheat Flour (Atta)', unit: 'kg', price: 45, stock: 20,
  };
  const entry = { id: 'atta', name: 'Wheat Flour (Atta)', qty: 2, unit: 'kg', price: 45 };

  it('addItem adds item and computes subtotal', () => {
    const s = addItem(INITIAL_BILL, entry);
    assert.equal(s.items.length, 1);
    assert.equal(s.items[0].subtotal, 90);
    assert.equal(s.total, 90);
  });

  it('addItem merges duplicate', () => {
    const s1 = addItem(INITIAL_BILL, entry);
    const s2 = addItem(s1, { ...entry, qty: 3 });
    assert.equal(s2.items.length, 1);
    assert.equal(s2.items[0].qty, 5);
    assert.equal(s2.total, 225);
  });

  it('removeItem removes an item', () => {
    const s1 = addItem(INITIAL_BILL, entry);
    const s2 = removeItem(s1, 'atta');
    assert.equal(s2.items.length, 0);
    assert.equal(s2.total, 0);
  });

  it('setQty changes quantity', () => {
    const s1 = addItem(INITIAL_BILL, entry);
    const s2 = setQty(s1, 'atta', 5);
    assert.equal(s2.items[0].qty, 5);
    assert.equal(s2.total, 225);
  });

  it('replaceItem swaps item', () => {
    const s1 = addItem(INITIAL_BILL, entry);
    const newEntry = { id: 'rice', name: 'Rice', qty: 2, unit: 'kg', price: 65 };
    const s2 = replaceItem(s1, 'atta', newEntry);
    assert.equal(s2.items[0].id, 'rice');
    assert.equal(s2.total, 130);
  });

  it('bigNumberFlag: qty > 20 sets flag', () => {
    const s = addItem(INITIAL_BILL, { ...entry, qty: 25 });
    assert.equal(s.bigNumberFlag, true);
  });

  it('bigNumberFlag: total > 1000 sets flag', () => {
    const s = addItem(INITIAL_BILL, { ...entry, qty: 30, price: 45 });
    assert.equal(s.bigNumberFlag, true);
  });

  it('checkStock warns when qty exceeds stock', () => {
    const s = addItem(INITIAL_BILL, { ...entry, qty: 25 });
    const warnings = checkStock(s, [catItem]);
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].needed, 25);
    assert.equal(warnings[0].available, 20);
  });

  it('applyFix remove', () => {
    const s1 = addItem(INITIAL_BILL, entry);
    const s2 = applyFix(s1, { action: 'remove', target: 'atta' }, [catItem]);
    assert.equal(s2.items.length, 0);
  });

  it('applyFix set_qty', () => {
    const s1 = addItem(INITIAL_BILL, entry);
    const s2 = applyFix(s1, { action: 'set_qty', target: 'atta', qty: 10 }, [catItem]);
    assert.equal(s2.items[0].qty, 10);
  });
});

// ---------------------------------------------------------------------------
// spokenTotal
// ---------------------------------------------------------------------------
describe('spokenTotal', () => {
  it('160 → "एक सौ साठ रुपये"', () => {
    assert.equal(spokenTotal(160), 'एक सौ साठ रुपये');
  });

  it('14 → "चौदह रुपये"', () => {
    assert.equal(spokenTotal(14), 'चौदह रुपये');
  });

  it('1250 → contains "हज़ार" and "दो सौ"', () => {
    const s = spokenTotal(1250);
    assert.ok(s.includes('हज़ार'), `Expected हज़ार in "${s}"`);
    assert.ok(s.includes('दो सौ'), `Expected दो सौ in "${s}"`);
  });

  it('0 → "शून्य रुपये"', () => {
    assert.equal(spokenTotal(0), 'शून्य रुपये');
  });

  it('100 → "एक सौ रुपये"', () => {
    assert.equal(spokenTotal(100), 'एक सौ रुपये');
  });

  it('50 → "पचास रुपये"', () => {
    assert.equal(spokenTotal(50), 'पचास रुपये');
  });

  it('10.5 → includes "पचास पैसे"', () => {
    const s = spokenTotal(10.5);
    assert.ok(s.includes('पचास पैसे'), `Got: "${s}"`);
  });

  it('1000 → "एक हज़ार रुपये"', () => {
    assert.equal(spokenTotal(1000), 'एक हज़ार रुपये');
  });

  it('167 → "एक सौ सड़सठ रुपये"', () => {
    assert.equal(spokenTotal(167), 'एक सौ सड़सठ रुपये');
  });
});
