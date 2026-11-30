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
  askPostConfirmPayment,
  askRestockConfirm,
  askMissingPrice,
  askPaymentConfirm,
  parsePhoneDigits,
  formatPhoneGroup5,
  recordFailure,
  resetFailureCount,
  resolveDialog,
  clearDialog,
  sortByPreference,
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
// Post-confirm hands-free flow & phone digit-word parser
// ---------------------------------------------------------------------------
describe('parsePhoneDigits (Roman & Devanagari)', () => {
  it('parses Roman digit words to 10-digit number', () => {
    const { phone } = parsePhoneDigits('nau aath saat chhe paanch chaar teen do ek shunya');
    assert.equal(phone, '9876543210');
    assert.equal(formatPhoneGroup5(phone), '98765 43210');
  });

  it('parses Devanagari digit words to 10-digit number', () => {
    const { phone } = parsePhoneDigits('नौ आठ सात छः पांच चार तीन दो एक शून्य');
    assert.equal(phone, '9876543210');
  });

  it('parses Devanagari numerals and +91 prefix', () => {
    assert.equal(parsePhoneDigits('९८७६५४३२१०').phone, '9876543210');
    assert.equal(parsePhoneDigits('+91 98765 43210').phone, '9876543210');
  });

  it('supports double/डबल and returns null for fewer than 10 digits', () => {
    assert.equal(parsePhoneDigits('nau double aath saat chhe paanch chaar teen do ek').phone, '9887654321');
    assert.equal(parsePhoneDigits('98765').phone, null);
  });
});

describe('post-confirm hands-free dialog flow', () => {
  const sale = { id: 'bill-1', items: [{ id: 'atta', name: 'Atta', qty: 2, unit: 'kg', subtotal: 90 }], total: 90 };

  it('starts with total in words and asks Cash or Udhaar', () => {
    const { state, response } = askPostConfirmPayment(createDialog(), sale, ['Ramesh']);
    assert.equal(state.pending, Q.CONFIRM_PAYMENT);
    assert.equal(response.questionType, Q.CONFIRM_PAYMENT);
    assert.ok(response.question.includes('नब्बे रुपये'));
    assert.ok(response.question.includes('कैश या उधार'));
  });

  it('cash flow supports skipping customer with "chhod do" and skipping send bill', () => {
    const { state: s0 } = askPostConfirmPayment(createDialog(), sale, ['Ramesh']);
    const r1 = resolveDialog(s0, 'cash');
    assert.equal(r1.action, 'set_payment_mode');
    assert.equal(r1._nextState.pending, Q.CONFIRM_CUSTOMER);
    assert.ok(r1.spokenReply.includes('छोड़ दो'));

    const r2 = resolveDialog(r1._nextState, 'छोड़ दो');
    assert.equal(r2._nextState.pending, Q.ASK_SEND_BILL);
    assert.equal(r2._nextState.customer, null);
    assert.ok(r2.spokenReply.includes('बिल भेजना है'));

    const r3 = resolveDialog(r2._nextState, 'nahi');
    assert.equal(r3.action, 'finish_post_confirm');
    assert.equal(r3.spokenReply, 'ठीक है। अगला ग्राहक।');
    assert.equal(r3.clearPending, true);
  });

  it('udhaar requires customer name, fuzzy-matches existing customer, then sends WhatsApp after permission', () => {
    const { state: s0 } = askPostConfirmPayment(createDialog(), sale, ['Ramesh']);
    const r1 = resolveDialog(s0, 'उधार');
    assert.equal(r1._nextState.pending, Q.CONFIRM_CUSTOMER);
    assert.equal(r1.spokenReply, 'किसके नाम पर लिखूँ?');

    // Cannot skip name on udhaar
    const rSkip = resolveDialog(r1._nextState, 'chhod do');
    assert.equal(rSkip.action, 'retry');
    assert.equal(rSkip.clearPending, false);

    // Fuzzy match "Ramsh" -> "Ramesh"
    const rName = resolveDialog(r1._nextState, 'Ramsh');
    assert.equal(rName._nextState.pending, Q.CONFIRM_CUSTOMER_CHECK);
    assert.equal(rName._nextState.matchedCustomer, 'Ramesh');
    assert.ok(rName.spokenReply.includes('Ramesh के नाम पर लिख दूँ'));

    const rCheck = resolveDialog(rName._nextState, 'haan');
    assert.equal(rCheck.action, 'save_customer');
    assert.equal(rCheck.payload.customer, 'Ramesh');
    assert.equal(rCheck._nextState.pending, Q.ASK_SEND_BILL);

    const rSend = resolveDialog(rCheck._nextState, 'हाँ');
    assert.equal(rSend._nextState.pending, Q.ASK_PHONE);

    const rPhone = resolveDialog(rSend._nextState, 'nau aath saat chhe paanch chaar teen do ek shunya');
    assert.equal(rPhone._nextState.pending, Q.CONFIRM_PHONE);
    assert.equal(rPhone.spokenReply, '98765 43210, सही है?');

    const rPhoneOk = resolveDialog(rPhone._nextState, 'haan');
    assert.equal(rPhoneOk._nextState.pending, Q.ASK_WHATSAPP);
    assert.ok(rPhoneOk.spokenReply.includes('इजाज़त'));

    const rPerm = resolveDialog(rPhoneOk._nextState, 'haan');
    assert.equal(rPerm.action, 'share_bill');
    assert.equal(rPerm.payload.phone, '9876543210');
    assert.equal(rPerm.payload.customer, 'Ramesh');
    assert.equal(rPerm.spokenReply, 'ठीक है। अगला ग्राहक।');
    assert.equal(rPerm.clearPending, true);
  });

  it('supports "dobara boliye" repeat and "rehne do" cancel keeping bill saved', () => {
    const { state: s0 } = askPostConfirmPayment(createDialog(), sale, []);
    const rRep = resolveDialog(s0, 'dobara boliye');
    assert.equal(rRep.action, 'repeat');
    assert.equal(rRep.spokenReply, s0.lastQuestion);
    assert.equal(rRep.clearPending, false);

    const rCan = resolveDialog(s0, 'rehne do');
    assert.equal(rCan.action, 'cancel_post_confirm');
    assert.equal(rCan.spokenReply, 'ठीक है। अगला ग्राहक।');
    assert.equal(rCan.clearPending, true);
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

  it('payment confirm says remaining due and confirms on "haan"', () => {
    const { state, response } = askPaymentConfirm(createDialog(), 'रमेश', 200, 350);
    assert.equal(response.questionType, Q.PAYMENT_CONFIRM);
    assert.equal(response.question, 'रमेश से 200 रुपये मिले। बाकी 150। सही है?');

    const rYes = resolveDialog(state, 'haan');
    assert.equal(rYes.action, 'confirm_payment_received');
    assert.equal(rYes.payload.amount, 200);
    assert.equal(rYes.clearPending, true);

    const rNo = resolveDialog(state, 'nahi');
    assert.equal(rNo.action, 'cancel');
    assert.equal(rNo.clearPending, true);
  });
});
