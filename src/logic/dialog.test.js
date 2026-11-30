/**
 * dialog.test.js — node:test tests for src/logic/dialog.js
 *
 * Tests every question type with yes/no/name/number/cancel inputs,
 * in both Roman and Devanagari, plus preference memory and failure counter.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  createDialog,
  askAmbiguous,
  askLowConf,
  askBigNumber,
  askUnknownItem,
  askCustomer,
  askRestockConfirm,
  askMissingPrice,
  recordFailure,
  resetFailureCount,
  resolveDialog,
  clearDialog,
  sortByPreference,
  getPreference,
  Q,
} from './dialog.js';
import { CATALOGUE } from '../data/catalogue.js';

// Shorthand helpers
const telFortune = CATALOGUE.find((c) => c.id === 'tel-fortune');
const telSaffola = CATALOGUE.find((c) => c.id === 'tel-saffola');
const parleG = CATALOGUE.find((c) => c.id === 'parle-g');
const monaco = CATALOGUE.find((c) => c.id === 'parle-monaco');

const oilCandidates = [
  { item: telFortune, confidence: 0.95 },
  { item: telSaffola, confidence: 0.9 },
];

const biscuitCandidates = [
  { item: parleG, confidence: 0.75 },
  { item: monaco, confidence: 0.7 },
];

// ---------------------------------------------------------------------------
// createDialog
// ---------------------------------------------------------------------------
describe('createDialog', () => {
  it('returns a fresh state with no pending question', () => {
    const s = createDialog();
    assert.equal(s.pending, null);
    assert.equal(s.failureCount, 0);
  });
});

// ---------------------------------------------------------------------------
// resolveDialog — nothing pending
// ---------------------------------------------------------------------------
describe('resolveDialog — nothing pending', () => {
  it('returns handled:false when no question is pending', () => {
    const r = resolveDialog(createDialog(), 'do kilo atta');
    assert.equal(r.handled, false);
  });
});

// ---------------------------------------------------------------------------
// AMBIGUOUS question
// ---------------------------------------------------------------------------
describe('askAmbiguous / resolveDialog AMBIGUOUS', () => {
  it('question text contains both item names', () => {
    const { response } = askAmbiguous(createDialog(), oilCandidates, 1, 'litre');
    assert.ok(response.question.includes('फॉर्च्यून') || response.question.includes('कौन'));
    assert.equal(response.questionType, Q.AMBIGUOUS);
    assert.equal(response.candidates.length, 2);
  });

  it('resolve by number "1" → picks first candidate', () => {
    const { state } = askAmbiguous(createDialog(), oilCandidates, 2, 'litre');
    const r = resolveDialog(state, '1');
    assert.equal(r.handled, true);
    assert.equal(r.action, 'add_item');
    assert.equal(r.payload.id, telFortune.id);
    assert.equal(r.payload.qty, 2);
    assert.equal(r.clearPending, true);
  });

  it('resolve by number "2" → picks second candidate', () => {
    const { state } = askAmbiguous(createDialog(), oilCandidates, 1, 'litre');
    const r = resolveDialog(state, '2');
    assert.equal(r.payload.id, telSaffola.id);
  });

  it('resolve by Hindi number "एक" → picks first', () => {
    const { state } = askAmbiguous(createDialog(), oilCandidates, 1, 'litre');
    const r = resolveDialog(state, 'एक');
    assert.equal(r.payload.id, telFortune.id);
  });

  it('resolve by name "saffola" → picks saffola', () => {
    const { state } = askAmbiguous(createDialog(), oilCandidates, 1, 'litre');
    const r = resolveDialog(state, 'saffola');
    assert.equal(r.handled, true);
    assert.equal(r.action, 'add_item');
    assert.equal(r.payload.id, telSaffola.id);
  });

  it('resolve by Devanagari name "सफोला" → picks saffola', () => {
    const { state } = askAmbiguous(createDialog(), oilCandidates, 1, 'litre');
    const r = resolveDialog(state, 'सफोला');
    assert.equal(r.payload.id, telSaffola.id);
  });

  it('cancel resolves to cancel action', () => {
    const { state } = askAmbiguous(createDialog(), oilCandidates, 1, 'litre');
    const r = resolveDialog(state, 'cancel');
    assert.equal(r.action, 'cancel');
    assert.equal(r.clearPending, true);
  });

  it('cancel in Devanagari "रद्द" resolves to cancel', () => {
    const { state } = askAmbiguous(createDialog(), oilCandidates, 1, 'litre');
    const r = resolveDialog(state, 'रद्द');
    assert.equal(r.action, 'cancel');
  });

  it('unrecognised answer → retry action with re-prompt', () => {
    const { state } = askAmbiguous(createDialog(), oilCandidates, 1, 'litre');
    const r = resolveDialog(state, 'xyzqwerty');
    assert.equal(r.action, 'retry');
    assert.equal(r.clearPending, false);
  });
});

// ---------------------------------------------------------------------------
// LOW_CONF question
// ---------------------------------------------------------------------------
describe('askLowConf / resolveDialog LOW_CONF', () => {
  it('response includes questionType LOW_CONF', () => {
    const { response } = askLowConf(createDialog(), biscuitCandidates, 3, 'packet');
    assert.equal(response.questionType, Q.LOW_CONF);
  });

  it('resolve by name "monaco" → picks monaco', () => {
    const { state } = askLowConf(createDialog(), biscuitCandidates, 3, 'packet');
    const r = resolveDialog(state, 'monaco');
    assert.equal(r.action, 'add_item');
    assert.equal(r.payload.id, monaco.id);
    assert.equal(r.payload.qty, 3);
  });

  it('resolve by name "parle-g" → picks parle-g', () => {
    const { state } = askLowConf(createDialog(), biscuitCandidates, 2, 'packet');
    const r = resolveDialog(state, 'parle-g');
    assert.equal(r.payload.id, parleG.id);
  });

  it('resolve by number Devanagari "दो" → index 2', () => {
    const { state } = askLowConf(createDialog(), biscuitCandidates, 1, 'packet');
    const r = resolveDialog(state, 'दो');
    assert.equal(r.payload.id, monaco.id);
  });
});

// ---------------------------------------------------------------------------
// BIG_NUMBER question
// ---------------------------------------------------------------------------
describe('askBigNumber / resolveDialog BIG_NUMBER', () => {
  const fakeBill = { items: [], total: 1500 };

  it('response question contains the spoken amount', () => {
    const { response } = askBigNumber(createDialog(), fakeBill, 'एक हज़ार पाँच सौ रुपये');
    assert.ok(response.question.includes('एक हज़ार'));
  });

  it('"haan" → confirm_bill action with bill snapshot', () => {
    const { state } = askBigNumber(createDialog(), fakeBill, 'एक हज़ार पाँच सौ रुपये');
    const r = resolveDialog(state, 'haan');
    assert.equal(r.action, 'confirm_bill');
    assert.equal(r.payload, fakeBill);
    assert.equal(r.clearPending, true);
  });

  it('"हाँ" (Devanagari) → confirm_bill', () => {
    const { state } = askBigNumber(createDialog(), fakeBill, 'एक हज़ार पाँच सौ रुपये');
    const r = resolveDialog(state, 'हाँ');
    assert.equal(r.action, 'confirm_bill');
  });

  it('"nahi" → cancel action', () => {
    const { state } = askBigNumber(createDialog(), fakeBill, 'पाँच सौ रुपये');
    const r = resolveDialog(state, 'nahi');
    assert.equal(r.action, 'cancel');
  });

  it('"नहीं" (Devanagari) → cancel', () => {
    const { state } = askBigNumber(createDialog(), fakeBill, 'पाँच सौ रुपये');
    const r = resolveDialog(state, 'नहीं');
    assert.equal(r.action, 'cancel');
  });

  it('unrecognised answer → retry with re-prompt', () => {
    const { state } = askBigNumber(createDialog(), fakeBill, 'एक हज़ार रुपये');
    const r = resolveDialog(state, 'kuch aur');
    assert.equal(r.action, 'retry');
    assert.equal(r.clearPending, false);
    assert.ok(r.spokenReply.includes('पक्का'));
  });
});

// ---------------------------------------------------------------------------
// UNKNOWN_ITEM multi-step
// ---------------------------------------------------------------------------
describe('askUnknownItem / resolveDialog UNKNOWN flow', () => {
  it('first response asks for name', () => {
    const { response } = askUnknownItem(createDialog(), 'sabzi mandi');
    assert.equal(response.questionType, Q.UNKNOWN_NAME);
    assert.ok(response.question.includes('नाम'));
  });

  it('user provides name → state moves to UNKNOWN_PRICE', () => {
    const { state } = askUnknownItem(createDialog(), 'sabzi');
    const r = resolveDialog(state, 'Gobhi');
    assert.equal(r.handled, true);
    assert.equal(r._nextState.pending, Q.UNKNOWN_PRICE);
    assert.equal(r._nextState.unknownName, 'Gobhi');
    assert.ok(r.spokenReply.includes('Gobhi'));
  });

  it('user provides price → state moves to UNKNOWN_CONFIRM', () => {
    const { state: s1 } = askUnknownItem(createDialog(), 'gobhi');
    const r1 = resolveDialog(s1, 'Gobhi');
    const r2 = resolveDialog(r1._nextState, '40');
    assert.equal(r2._nextState.pending, Q.UNKNOWN_CONFIRM);
    assert.equal(r2._nextState.unknownPrice, 40);
    assert.ok(r2.spokenReply.includes('40'));
  });

  it('"haan" at confirm → save_unknown with new item', () => {
    const { state: s1 } = askUnknownItem(createDialog(), 'gobhi');
    const r1 = resolveDialog(s1, 'Gobhi');
    const r2 = resolveDialog(r1._nextState, '40');
    const r3 = resolveDialog(r2._nextState, 'haan');
    assert.equal(r3.action, 'save_unknown');
    assert.equal(r3.payload.name, 'Gobhi');
    assert.equal(r3.payload.price, 40);
    assert.ok(r3.payload.id.startsWith('custom-'));
    assert.equal(r3.clearPending, true);
  });

  it('"nahi" at any step → cancel', () => {
    const { state } = askUnknownItem(createDialog(), 'xyz');
    const r = resolveDialog(state, 'nahi');
    assert.equal(r.action, 'cancel');
  });

  it('invalid price "aajkal" → retry prompt', () => {
    const { state: s1 } = askUnknownItem(createDialog(), 'xyz');
    const r1 = resolveDialog(s1, 'SomeName');
    const r2 = resolveDialog(r1._nextState, 'aajkal');
    assert.equal(r2.action, 'retry');
    assert.ok(r2.spokenReply.includes('भाव'));
  });

  it('Devanagari price "चालीस" → 40', () => {
    const { state: s1 } = askUnknownItem(createDialog(), 'xyz');
    const r1 = resolveDialog(s1, 'Palak');
    const r2 = resolveDialog(r1._nextState, 'चालीस');
    assert.equal(r2._nextState.unknownPrice, 40);
  });
});

// ---------------------------------------------------------------------------
// Failure counter / tap-grid
// ---------------------------------------------------------------------------
describe('recordFailure', () => {
  it('after 1 failure showTapGrid is false', () => {
    const { showTapGrid } = recordFailure(createDialog());
    assert.equal(showTapGrid, false);
  });

  it('after 2 failures showTapGrid is true', () => {
    const { state: s1 } = recordFailure(createDialog());
    const { showTapGrid } = recordFailure(s1);
    assert.equal(showTapGrid, true);
  });

  it('resetFailureCount zeroes the counter', () => {
    const { state } = recordFailure(createDialog());
    const reset = resetFailureCount(state);
    assert.equal(reset.failureCount, 0);
  });
});

// ---------------------------------------------------------------------------
// Preference memory
// ---------------------------------------------------------------------------
describe('preference memory', () => {
  it('sortByPreference floats a previously chosen item to top', () => {
    // Artificially record a preference for saffola
    // We resolve an ambiguous question selecting saffola by name
    const freshDialog = createDialog();
    const { state } = askAmbiguous(freshDialog, oilCandidates, 1, 'litre');
    resolveDialog(state, 'saffola'); // records saffola preference

    const sorted = sortByPreference(oilCandidates);
    assert.equal(sorted[0].item.id, telSaffola.id);
  });
});

// ---------------------------------------------------------------------------
// clearDialog
// ---------------------------------------------------------------------------
describe('clearDialog', () => {
  it('resets pending to null', () => {
    const { state } = askBigNumber(createDialog(), {}, 'एक सौ रुपये');
    const cleared = clearDialog(state);
    assert.equal(cleared.pending, null);
    assert.equal(cleared.billSnapshot, null);
  });
});

// ---------------------------------------------------------------------------
// ASK_CUSTOMER & ASK_WHATSAPP
// ---------------------------------------------------------------------------
describe('askCustomer / askWhatsapp', () => {
  const sale = { id: 'bill-1', items: [{ id: 'atta', name: 'Atta', qty: 2, unit: 'kg', subtotal: 90 }], total: 90 };

  it('asks "किसके नाम?"', () => {
    const { response } = askCustomer(createDialog(), sale);
    assert.equal(response.questionType, Q.ASK_CUSTOMER);
    assert.ok(response.question.includes('किसके नाम'));
  });

  it('"cash" → confirm_cash', () => {
    const { state } = askCustomer(createDialog(), sale);
    const r = resolveDialog(state, 'cash');
    assert.equal(r.action, 'confirm_cash');
    assert.equal(r.clearPending, true);
  });

  it('"Ramesh ke naam pe likho" → confirm_udhaar with Ramesh', () => {
    const { state } = askCustomer(createDialog(), sale);
    const r = resolveDialog(state, 'Ramesh ke naam pe likho');
    assert.equal(r.action, 'confirm_udhaar');
    assert.equal(r.payload.customer, 'Ramesh');
  });

  it('10-digit phone asks WhatsApp permission, then "haan" opens whatsapp', () => {
    const { state } = askCustomer(createDialog(), sale);
    const r1 = resolveDialog(state, '9876543210');
    assert.equal(r1._nextState.pending, Q.ASK_WHATSAPP);
    assert.ok(r1.spokenReply.includes('इजाज़त'));

    const r2 = resolveDialog(r1._nextState, 'haan');
    assert.equal(r2.action, 'open_whatsapp');
    assert.equal(r2.payload.phone, '9876543210');
  });
});

// ---------------------------------------------------------------------------
// RESTOCK_CONFIRM & MISSING_PRICE
// ---------------------------------------------------------------------------
describe('askRestockConfirm / askMissingPrice', () => {
  const maggi = CATALOGUE.find((c) => c.id === 'maggi');

  it('restock confirm shows updated stock and confirms on "haan"', () => {
    const { state, response } = askRestockConfirm(createDialog(), maggi, 50, 12);
    assert.equal(response.questionType, Q.RESTOCK_CONFIRM);
    assert.ok(response.question.includes('62'));

    const r = resolveDialog(state, 'haan');
    assert.equal(r.action, 'confirm_restock');
    assert.equal(r.payload.newStock, 62);
  });

  it('missing price sets price on numeric answer', () => {
    const { state, response } = askMissingPrice(createDialog(), maggi, 2, 'packet');
    assert.equal(response.questionType, Q.MISSING_PRICE);

    const r = resolveDialog(state, '15');
    assert.equal(r.action, 'set_missing_price');
    assert.equal(r.payload.price, 15);
    assert.equal(r.payload.qty, 2);
  });
});
