/**
 * useBilling.js — custom hook encapsulating the billing, confirm, restock,
 * price-update, summary-voice, and demo pipelines backed by store.js.
 */
import { useState, useRef, useCallback, useEffect } from 'react';
import { parseUtterance } from '../logic/parser.js';
import { spokenTotal } from '../logic/spokenTotal.js';
import { addItem, removeItem, applyFix, INITIAL_BILL } from '../logic/bill.js';
import { findItem, isAmbiguous } from '../logic/matcher.js';
import {
  createDialog, askAmbiguous, askLowConf, askBigNumber, askUnknownItem,
  askPostConfirmPayment, askRestockConfirm, askMissingPrice, askPaymentConfirm,
  matchExistingCustomer, recordFailure, resetFailureCount, resolveDialog, clearDialog,
  POST_CONFIRM_STATES,
} from '../logic/dialog.js';
import {
  getCatalogueItems, recordSale, assignSalePayment,
  restockItem, updateItemPrice, addCustomItemToStore,
  recordChoicePreference, getTodaySummary, getCustomerBuyAgain,
  recordUdhaarPayment, getCashBook, findCustomerKey,
  loadSampleData, clearSampleData,
} from '../store.js';
import { buildReceiptLink, buildShareMessage } from '../logic/receipt.js';
import { getStrings } from '../i18n.js';
import { hasSpeechSupport, isMicAvailable, transcribe, listenAuto } from '../voice/transcribe.js';
import { fetchApiStatus, recordApiCode } from '../voice/apiStatus.js';
import { speak, cancelSpeech } from '../voice/speak.js';

function entryFromCatItem(catItem, qty, unit) {
  return {
    id: catItem.id,
    name: catItem.english,
    hindi: catItem.hindi,
    marathi: catItem.marathi,
    emoji: catItem.emoji,
    qty,
    unit: unit ?? catItem.unit,
    price: catItem.price,
  };
}

export { buildShareMessage };

function buildWhatsAppUrl(phone, message) {
  const digits = (phone || '').replace(/\D/g, '');
  const normalizedPhone = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`;
}

const LLM_COUNTER_KEY = 'bolbill_llm_counter';
const LLM_DAILY_LIMIT = 15;
let serverLlmUnavailable = false;

function canUseLLM() {
  const today = new Date().toISOString().slice(0, 10);
  let stored;
  try {
    stored = JSON.parse(localStorage.getItem(LLM_COUNTER_KEY) || '{}');
  } catch {
    stored = {};
  }
  if (stored.date !== today) return true;
  return (stored.count || 0) < LLM_DAILY_LIMIT;
}

function incrementLLMCounter() {
  const today = new Date().toISOString().slice(0, 10);
  let stored;
  try {
    stored = JSON.parse(localStorage.getItem(LLM_COUNTER_KEY) || '{}');
  } catch {
    stored = {};
  }
  if (stored.date !== today) {
    stored = { date: today, count: 0 };
  }
  stored.count += 1;
  localStorage.setItem(LLM_COUNTER_KEY, JSON.stringify(stored));
}

async function tryLLM(text) {
  const status = await fetchApiStatus();
  if (!status.llm || serverLlmUnavailable || !canUseLLM()) return null;
  try {
    const res = await fetch('/api/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    recordApiCode('/api/parse', res.status);
    if (res.status === 503) {
      serverLlmUnavailable = true;
      return null;
    }
    incrementLLMCounter();
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const DEMO_SENTENCES = [
  'Do kilo atta, ek litre tel, do Parle-G',
  'Don kilo sakhar ani ek dozen anda dya',
  'Teen Maggi aur aadha kilo chai patti',
  'Nahi, teen kilo',
  '50 packet Maggi add karo',
  'Ramesh ke naam pe likho',
];

export function useBilling({ lang, store, setStore, onOpenSummary }) {
  const [bill, setBill] = useState(INITIAL_BILL);
  const [heardText, setHeardText] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [spokenFallbackText, setSpokenFallbackText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [hasMic, setHasMic] = useState(hasSpeechSupport);
  const [pendingQuestion, setPendingQuestion] = useState(null);
  const [showTapGrid, setShowTapGrid] = useState(false);
  const [whatsappUrl, setWhatsappUrl] = useState('');
  const [shareInfo, setShareInfo] = useState(null);
  const [demoIndex, setDemoIndex] = useState(0);

  const lastItemRef = useRef(null);
  const stopRecRef = useRef(null);
  const pressStartRef = useRef(0);
  const speakEpochRef = useRef(0);
  const handleTextRef = useRef(null);
  const billRef = useRef(INITIAL_BILL);
  const prevBillRef = useRef(null);
  const dialogRef = useRef(createDialog());
  const storeRef = useRef(store);
  storeRef.current = store;

  useEffect(() => {
    fetchApiStatus().then(() => {
      setHasMic(isMicAvailable());
    });
  }, []);

  const updateBill = useCallback((next) => {
    setBill(next);
    billRef.current = next;
  }, []);

  const updateDialog = useCallback((next) => {
    dialogRef.current = next;
  }, []);

  const cancelListening = useCallback(() => {
    if (stopRecRef.current) {
      stopRecRef.current(true);
      stopRecRef.current = null;
    }
    setIsListening(false);
  }, []);

  const sayAndShow = useCallback((text, { autoListenAfter = false } = {}) => {
    if (!text) return;
    speakEpochRef.current += 1;
    const epoch = speakEpochRef.current;

    // Never listen while speech is playing
    cancelListening();

    speak(text, lang).then(({ usedFallback }) => {
      if (speakEpochRef.current !== epoch) return;
      if (usedFallback) setSpokenFallbackText(text);
      else setSpokenFallbackText('');

      if (!autoListenAfter) return;
      const curPending = dialogRef.current?.pending;
      if (!curPending || !POST_CONFIRM_STATES.has(curPending)) return;

      stopRecRef.current = listenAuto(lang, {
        timeoutMs: 8000,
        onStart: () => {
          if (speakEpochRef.current === epoch) setIsListening(true);
        },
        onInterim: (interim) => {
          if (speakEpochRef.current === epoch && interim) setHeardText(interim);
        },
        onNotice: (notice) => {
          if (speakEpochRef.current === epoch && notice) setInfoMsg(notice);
        },
        onResult: (heard) => {
          stopRecRef.current = null;
          setIsListening(false);
          if (speakEpochRef.current !== epoch) return;
          if (heard && handleTextRef.current) {
            handleTextRef.current(heard);
          }
        },
        onTimeout: () => {
          // 8s silence — stop listening cleanly and keep tap buttons visible
          stopRecRef.current = null;
          setIsListening(false);
        },
        onError: (errMsg) => {
          stopRecRef.current = null;
          setIsListening(false);
          setHasMic(isMicAvailable());
          if (errMsg) setStatusMsg(errMsg);
        },
      });
    });
  }, [lang, cancelListening]);

  const confirmBill = useCallback(() => {
    const activeBill = billRef.current;
    if (!activeBill.items.length) return null;

    const { store: nextStore, sale } = recordSale(storeRef.current, {
      items: activeBill.items,
      total: activeBill.total,
      paymentMode: 'cash',
    });
    setStore(nextStore);
    storeRef.current = nextStore;
    updateBill(INITIAL_BILL);
    lastItemRef.current = null;
    prevBillRef.current = null;

    const knownCustomers = Object.keys(nextStore.udhaarLedger || {});
    const { state: ds, response } = askPostConfirmPayment(
      clearDialog(dialogRef.current),
      sale,
      knownCustomers
    );
    updateDialog(ds);
    setPendingQuestion({
      ...response,
      paymentMode: ds.paymentMode,
      knownCustomers: ds.knownCustomers,
    });
    setInfoMsg(`${getStrings(lang).spoken.billConfirmed} ₹${sale.total}`);
    sayAndShow(response.question, { autoListenAfter: true });
    return sale;
  }, [lang, setStore, updateBill, updateDialog, sayAndShow]);

  const readCashTotalAloud = useCallback((targetStore = storeRef.current) => {
    const cashBook = getCashBook(targetStore);
    const text = `आज कुल ${spokenTotal(cashBook.cashIn)} कैश आया।`;
    setInfoMsg(`Cash In: ₹${cashBook.cashIn}`);
    sayAndShow(text);
    return text;
  }, [sayAndShow]);

  const readSummaryAloud = useCallback((targetStore = storeRef.current) => {
    const t = getStrings(lang);
    const summary = getTodaySummary(targetStore);
    const topPart = summary.topItems.length
      ? ` टॉप सामान: ${summary.topItems.slice(0, 3).map((i) => i.hindi || i.name).join(', ')}।`
      : '';
    const lowPart = summary.lowStock.length
      ? ` कम स्टॉक: ${summary.lowStock.length} सामान।`
      : '';
    const udhaarTotal = summary.udhaarEntries.reduce((s, u) => s + u.amount, 0);
    const udhaarPart = udhaarTotal > 0 ? ` कुल उधार ${spokenTotal(udhaarTotal)}।` : '';
    const text = `${t.spoken.summaryHeader} ${spokenTotal(summary.totalSales)}। कुल ${summary.billCount} बिल।${topPart}${lowPart}${udhaarPart}`;
    sayAndShow(text);
    return text;
  }, [lang, sayAndShow]);

  const handleText = useCallback(async (text, options = {}) => {
    const { isDemo = false } = options;
    if (!text?.trim()) return;

    speakEpochRef.current += 1;
    cancelSpeech();
    cancelListening();

    setHeardText(text);
    setStatusMsg('');
    setInfoMsg('');
    setWhatsappUrl('');
    setShareInfo(null);
    setSpokenFallbackText('');

    const curCatalogue = getCatalogueItems(storeRef.current);
    const curDialog = dialogRef.current;

    // 1. Pending dialog answer
    if (curDialog.pending && !isDemo) {
      const resolution = resolveDialog(curDialog, text);

      if (resolution.handled) {
        if (resolution.action === 'repeat') {
          sayAndShow(resolution.spokenReply, {
            autoListenAfter: POST_CONFIRM_STATES.has(curDialog.pending),
          });
          return;
        }

        if (resolution._nextState) {
          if (resolution.action === 'set_payment_mode' && resolution.payload) {
            const { sale, paymentMode } = resolution.payload;
            const nextStore = assignSalePayment(storeRef.current, sale.id, { paymentMode });
            setStore(nextStore);
            storeRef.current = nextStore;
          }
          if (resolution.action === 'save_customer' && resolution.payload) {
            const { sale, paymentMode, customer } = resolution.payload;
            const nextStore = assignSalePayment(storeRef.current, sale.id, { paymentMode, customer });
            setStore(nextStore);
            storeRef.current = nextStore;
            setInfoMsg(paymentMode === 'udhaar' ? `${customer}: +₹${sale.total}` : customer);
          }

          const ns = resolution._nextState;
          updateDialog(ns);
          setPendingQuestion({
            questionType: ns.pending,
            question: resolution.spokenReply,
            candidates: [],
            paymentMode: ns.paymentMode,
            matchedCustomer: ns.matchedCustomer,
            knownCustomers: ns.knownCustomers,
            phone: ns.phone,
            handsFree: POST_CONFIRM_STATES.has(ns.pending),
          });
          sayAndShow(resolution.spokenReply, {
            autoListenAfter: POST_CONFIRM_STATES.has(ns.pending),
          });
          return;
        }

        if (resolution.clearPending) {
          updateDialog(clearDialog(curDialog));
          setPendingQuestion(null);
        }

        if (resolution.action === 'add_item' && resolution.payload) {
          const catItem = curCatalogue.find((c) => c.id === resolution.payload.id) ?? resolution.payload;
          const nextStore = recordChoicePreference(storeRef.current, catItem.id);
          setStore(nextStore);
          storeRef.current = nextStore;

          if (catItem.price == null) {
            const { state: ds, response } = askMissingPrice(
              dialogRef.current,
              catItem,
              resolution.payload.qty,
              resolution.payload.unit
            );
            updateDialog(ds);
            setPendingQuestion(response);
            sayAndShow(response.question);
            return;
          }

          const entry = entryFromCatItem(catItem, resolution.payload.qty, resolution.payload.unit);
          const next = addItem(billRef.current, entry);
          updateBill(next);
          lastItemRef.current = catItem;

          if (next.bigNumberFlag) {
            prevBillRef.current = billRef.current;
            const { state: ds, response } = askBigNumber(dialogRef.current, next, spokenTotal(next.total));
            updateDialog(ds);
            setPendingQuestion(response);
            sayAndShow(response.question);
            return;
          }

          sayAndShow(spokenTotal(next.total));
          return;
        }

        if (resolution.action === 'set_missing_price' && resolution.payload) {
          const { item, qty, unit, price } = resolution.payload;
          const nextStore = updateItemPrice(storeRef.current, item.id, price);
          setStore(nextStore);
          storeRef.current = nextStore;

          const updatedItem = { ...item, price };
          const entry = entryFromCatItem(updatedItem, qty, unit);
          const next = addItem(billRef.current, entry);
          updateBill(next);
          lastItemRef.current = updatedItem;
          sayAndShow(`${resolution.spokenReply} ${spokenTotal(next.total)}`);
          return;
        }

        if (resolution.action === 'save_unknown' && resolution.payload) {
          const item = resolution.payload;
          const nextStore = addCustomItemToStore(storeRef.current, {
            id: item.id,
            hindi: item.hindi,
            marathi: item.marathi,
            english: item.english,
            brands: [],
            sizes: [],
            aliases: [item.english.toLowerCase()],
            unit: item.unit,
            price: item.price,
            emoji: item.emoji,
            stock: 20,
          });
          setStore(nextStore);
          storeRef.current = nextStore;
          const next = addItem(billRef.current, item);
          updateBill(next);
          sayAndShow(`${resolution.spokenReply} ${spokenTotal(next.total)}`);
          return;
        }

        if (resolution.action === 'share_bill' && resolution.payload) {
          const { phone, sale, customer } = resolution.payload;
          const finalMode = curDialog.paymentMode || sale.paymentMode || 'cash';
          const finalCustomer = customer ?? curDialog.customer ?? null;
          const nextStore = assignSalePayment(storeRef.current, sale.id, {
            paymentMode: finalMode,
            customer: finalCustomer,
            phone,
          });
          setStore(nextStore);
          storeRef.current = nextStore;

          const latestSale = nextStore.salesLog.find((s) => s.id === sale.id) || {
            ...sale,
            paymentMode: finalMode,
            customer: finalCustomer,
            phone,
          };
          const buyAgain = getCustomerBuyAgain(
            nextStore,
            finalCustomer,
            latestSale.id,
            (latestSale.items || []).map((i) => i.id),
            lang
          );
          const shareOpts = { shopProfile: nextStore.shopProfile, lang, buyAgain };
          const link = buildReceiptLink(latestSale, finalCustomer, shareOpts);
          const message = buildShareMessage(latestSale, finalCustomer, { ...shareOpts, link });
          const url = buildWhatsAppUrl(phone, message);

          setWhatsappUrl(url);
          setShareInfo({ link, message, shopName: nextStore.shopProfile?.shopName || 'My Kirana Store' });
          updateBill(INITIAL_BILL);
          setInfoMsg(`WhatsApp: ${phone}`);
          sayAndShow(resolution.spokenReply);
          if (typeof window !== 'undefined' && window.open) {
            window.open(url, '_blank', 'noopener,noreferrer');
          }
          return;
        }

        if (resolution.action === 'finish_post_confirm' || resolution.action === 'cancel_post_confirm') {
          const targetSale = resolution.payload;
          if (targetSale) {
            const latestSale = storeRef.current.salesLog.find((s) => s.id === targetSale.id) || targetSale;
            const finalCustomer = latestSale.customer ?? curDialog.customer ?? null;
            const buyAgain = getCustomerBuyAgain(
              storeRef.current,
              finalCustomer,
              latestSale.id,
              (latestSale.items || []).map((i) => i.id),
              lang
            );
            const shareOpts = { shopProfile: storeRef.current.shopProfile, lang, buyAgain };
            const link = buildReceiptLink(latestSale, finalCustomer, shareOpts);
            const message = buildShareMessage(latestSale, finalCustomer, { ...shareOpts, link });
            setShareInfo({ link, message, shopName: storeRef.current.shopProfile?.shopName || 'My Kirana Store' });
          }
          updateBill(INITIAL_BILL);
          setInfoMsg(resolution.spokenReply);
          sayAndShow(resolution.spokenReply);
          return;
        }

        if (resolution.action === 'retry') {
          sayAndShow(resolution.spokenReply, {
            autoListenAfter: POST_CONFIRM_STATES.has(curDialog.pending),
          });
          return;
        }

        if (resolution.action === 'confirm_restock' && resolution.payload) {
          const { item, qty, newStock } = resolution.payload;
          const nextStore = restockItem(storeRef.current, item.id, qty);
          setStore(nextStore);
          storeRef.current = nextStore;
          setInfoMsg(`${item.english}: +${qty} ${item.unit} (${newStock})`);
          sayAndShow(resolution.spokenReply);
          return;
        }

        if (resolution.action === 'confirm_payment_received' && resolution.payload) {
          const { customer, amount } = resolution.payload;
          const { store: nextStore, remainingDue, customerKey } = recordUdhaarPayment(
            storeRef.current,
            customer,
            amount
          );
          setStore(nextStore);
          storeRef.current = nextStore;
          setInfoMsg(`${customerKey}: -₹${amount} (बाकी ₹${remainingDue})`);
          sayAndShow(resolution.spokenReply);
          return;
        }

        if (resolution.action === 'confirm_bill') {
          prevBillRef.current = null;
          sayAndShow(resolution.spokenReply);
          return;
        }

        if (resolution.action === 'cancel') {
          if (prevBillRef.current) {
            updateBill(prevBillRef.current);
            prevBillRef.current = null;
          }
          sayAndShow(resolution.spokenReply);
          return;
        }

        sayAndShow(resolution.spokenReply);
        return;
      }
    }

    // 2. Rule-based parse
    let parsed = parseUtterance(text, { lastItem: lastItemRef.current, lang });

    // 3. LLM fallback on low confidence or unknown (skip on demo)
    const needsFallback =
      !isDemo &&
      (parsed.confidence < 0.7 ||
        (parsed.intent === 'bill' && parsed.items.length === 0) ||
        parsed.intent === 'unknown');

    if (needsFallback) {
      const llmResult = await tryLLM(text);
      if (llmResult && llmResult.intent && llmResult.intent !== 'unknown') {
        parsed = { ...llmResult, confidence: llmResult.confidence ?? 0.8 };
      }
    }

    // 4. Unknown
    if (parsed.intent === 'unknown') {
      const { state: ds1, showTapGrid: grid } = recordFailure(curDialog);
      if (grid) {
        updateDialog(clearDialog(ds1));
        setPendingQuestion(null);
        setShowTapGrid(true);
        sayAndShow(getStrings(lang).spoken.heardUnclear);
        return;
      }
      const { state: ds2, response } = askUnknownItem(ds1, text);
      updateDialog(ds2);
      setPendingQuestion(response);
      sayAndShow(response.question);
      return;
    }

    updateDialog(resetFailureCount(curDialog));
    setShowTapGrid(false);

    // 5. Confirm intent ("pakka")
    if (parsed.intent === 'confirm') {
      if (parsed.payment_mode === 'cash' && curDialog.pending === 'ask_customer') {
        return;
      }
      confirmBill();
      return;
    }

    // 6. Summary intent ("Aaj ka hisaab" / "आज कितना कैश आया")
    if (parsed.intent === 'summary') {
      if (parsed.summary_type === 'cash') {
        readCashTotalAloud(storeRef.current);
        if (onOpenSummary) onOpenSummary('cashbook');
      } else {
        readSummaryAloud(storeRef.current);
        if (onOpenSummary) onOpenSummary('hisaab');
      }
      return;
    }

    // 6b. Udhaar repayment received ("Ramesh ne 200 diye")
    if (parsed.intent === 'payment_received' && parsed.customer && parsed.amount > 0) {
      const ledger = storeRef.current.udhaarLedger || {};
      const known = Object.keys(ledger);
      const matched = matchExistingCustomer(parsed.customer, known) || findCustomerKey(ledger, parsed.customer);
      const currentDue = Number(ledger[matched]) || 0;
      const { state: ds, response } = askPaymentConfirm(curDialog, matched, parsed.amount, currentDue);
      updateDialog(ds);
      setPendingQuestion(response);
      sayAndShow(response.question);
      return;
    }

    // 7. Price update intent ("Aashirvaad atta 250")
    if (parsed.intent === 'price_update' && parsed.items?.[0]) {
      const target = parsed.items[0];
      const matched = target.id ? null : findItem(target.name ?? target.query ?? '')?.item;
      const targetId = target.id ?? matched?.id;
      const catItem = curCatalogue.find((c) => c.id === targetId);
      if (catItem && target.price != null) {
        const nextStore = updateItemPrice(storeRef.current, catItem.id, target.price);
        setStore(nextStore);
        storeRef.current = nextStore;
        const msg = `${catItem.hindi} का नया भाव ₹${target.price}।`;
        setInfoMsg(`${catItem.english}: ₹${target.price}/${catItem.unit}`);
        sayAndShow(msg);
      }
      return;
    }

    // 8. Restock intent ("50 packet Maggi add karo")
    if (parsed.intent === 'restock' && parsed.items?.[0]) {
      const target = parsed.items[0];
      const matched = target.id ? null : findItem(target.name ?? target.query ?? '')?.item;
      const targetId = target.id ?? matched?.id;
      const catItem = curCatalogue.find((c) => c.id === targetId);
      if (catItem) {
        const curStock = catItem.stock ?? 0;
        if (isDemo) {
          const nextStore = restockItem(storeRef.current, catItem.id, target.qty);
          setStore(nextStore);
          storeRef.current = nextStore;
          const newStock = Math.round((curStock + target.qty) * 100) / 100;
          setInfoMsg(`${catItem.english}, ${target.qty} ${catItem.unit} add. Stock: ${newStock}`);
          sayAndShow(`${catItem.hindi}, ${target.qty} ${catItem.unit} जोड़ें। अभी स्टॉक ${newStock}।`);
          return;
        }
        const { state: ds, response } = askRestockConfirm(curDialog, catItem, target.qty, curStock);
        updateDialog(ds);
        setPendingQuestion(response);
        setInfoMsg(`${catItem.english}, ${target.qty} ${catItem.unit} add. Abhi stock ${Math.round((curStock + target.qty) * 100) / 100}. Sahi hai?`);
        sayAndShow(response.question);
      }
      return;
    }

    // 9. Udhaar intent ("Ramesh ke naam pe likho")
    if (parsed.intent === 'udhaar' && parsed.customer) {
      if (billRef.current.items.length > 0) {
        const { store: nextStore, sale } = recordSale(storeRef.current, {
          items: billRef.current.items,
          total: billRef.current.total,
          paymentMode: 'udhaar',
          customer: parsed.customer,
        });
        setStore(nextStore);
        storeRef.current = nextStore;
        updateBill(INITIAL_BILL);
        lastItemRef.current = null;
        setInfoMsg(`${parsed.customer}: +₹${sale.total} udhaar`);
        sayAndShow(`${parsed.customer} के नाम उधार लिखा गया।`);
      }
      return;
    }

    // 10. Bill intent
    if (parsed.intent === 'bill' && parsed.items?.length) {
      const previousBill = billRef.current;
      let currentBill = previousBill;
      let pendingPrompt = null;

      for (const parsedItem of parsed.items) {
        const matchResult = findItem(parsedItem.query ?? parsedItem.name);

        if (!matchResult.item) {
          const { state: ds, response } = askUnknownItem(
            dialogRef.current,
            parsedItem.query ?? parsedItem.name,
            parsedItem.qty,
            parsedItem.unit
          );
          updateDialog(ds);
          pendingPrompt = response;
          break;
        }

        if (!isDemo && isAmbiguous(matchResult)) {
          const { state: ds, response } = askAmbiguous(
            dialogRef.current,
            matchResult.candidates,
            parsedItem.qty,
            parsedItem.unit
          );
          updateDialog(ds);
          pendingPrompt = response;
          break;
        }

        if (!isDemo && matchResult.confidence < 0.7) {
          const { state: ds, response } = askLowConf(
            dialogRef.current,
            matchResult.candidates,
            parsedItem.qty,
            parsedItem.unit
          );
          updateDialog(ds);
          pendingPrompt = response;
          break;
        }

        const catItem = curCatalogue.find((c) => c.id === matchResult.item.id) ?? matchResult.item;

        if (!isDemo && catItem.price == null) {
          const { state: ds, response } = askMissingPrice(
            dialogRef.current,
            catItem,
            parsedItem.qty,
            parsedItem.unit
          );
          updateDialog(ds);
          pendingPrompt = response;
          break;
        }

        const effectiveItem = catItem.price == null ? { ...catItem, price: matchResult.item.price } : catItem;
        const entry = entryFromCatItem(effectiveItem, parsedItem.qty, parsedItem.unit);
        currentBill = addItem(currentBill, entry);
        lastItemRef.current = effectiveItem;
      }

      updateBill(currentBill);

      if (pendingPrompt) {
        setPendingQuestion(pendingPrompt);
        sayAndShow(pendingPrompt.question);
        return;
      }

      if (!isDemo && currentBill.bigNumberFlag) {
        prevBillRef.current = previousBill;
        const totalWords = spokenTotal(currentBill.total);
        const { state: ds, response } = askBigNumber(dialogRef.current, currentBill, totalWords);
        updateDialog(ds);
        setPendingQuestion(response);
        sayAndShow(response.question);
        return;
      }

      sayAndShow(spokenTotal(currentBill.total));
      return;
    }

    // 11. Fix intents
    if (parsed.intent === 'fix' && parsed.fix) {
      const fixed = applyFix(billRef.current, parsed.fix, curCatalogue);
      if (fixed) {
        updateBill(fixed);
        sayAndShow(fixed.total > 0 ? spokenTotal(fixed.total) : 'सामान हटाया गया।');
      }
    }
  }, [lang, setStore, updateBill, updateDialog, sayAndShow, cancelListening, confirmBill, readSummaryAloud, readCashTotalAloud, onOpenSummary]);

  handleTextRef.current = handleText;

  const selectFromTapGrid = useCallback((catItem) => {
    setShowTapGrid(false);
    setPendingQuestion(null);
    updateDialog(clearDialog(resetFailureCount(dialogRef.current)));
    const curCatalogue = getCatalogueItems(storeRef.current);
    const liveItem = curCatalogue.find((c) => c.id === catItem.id) ?? catItem;
    if (liveItem.price == null) {
      const { state: ds, response } = askMissingPrice(dialogRef.current, liveItem, 1, liveItem.unit);
      updateDialog(ds);
      setPendingQuestion(response);
      sayAndShow(response.question);
      return;
    }
    const entry = entryFromCatItem(liveItem, 1, null);
    const next = addItem(billRef.current, entry);
    updateBill(next);
    lastItemRef.current = liveItem;
    sayAndShow(spokenTotal(next.total));
  }, [updateBill, updateDialog, sayAndShow]);

  const closeTapGrid = useCallback(() => setShowTapGrid(false), []);

  const removeItemById = useCallback((itemId) => {
    const next = removeItem(billRef.current, itemId);
    updateBill(next);
    if (next.total > 0) sayAndShow(spokenTotal(next.total));
  }, [updateBill, sayAndShow]);

  const startListening = useCallback(() => {
    if (stopRecRef.current || isListening) return;
    speakEpochRef.current += 1;
    cancelSpeech();
    pressStartRef.current = Date.now();
    setStatusMsg('');

    stopRecRef.current = transcribe(
      lang,
      (text) => {
        stopRecRef.current = null;
        setIsListening(false);
        if (text) {
          handleText(text);
        } else {
          const { state: ds, showTapGrid: grid } = recordFailure(dialogRef.current);
          updateDialog(ds);
          if (grid) setShowTapGrid(true);
          sayAndShow(getStrings(lang).spoken.heardUnclear);
        }
      },
      (errMsg) => {
        stopRecRef.current = null;
        setIsListening(false);
        setHasMic(isMicAvailable());
        setStatusMsg(errMsg);
        const { state: ds, showTapGrid: grid } = recordFailure(dialogRef.current);
        updateDialog(ds);
        if (grid) setShowTapGrid(true);
      },
      (interimText) => {
        if (interimText) setHeardText(interimText);
      },
      () => {
        setIsListening(true);
      },
      (noticeMsg) => {
        if (noticeMsg) setInfoMsg(noticeMsg);
      }
    );
  }, [lang, isListening, handleText, updateDialog, sayAndShow]);

  const stopListening = useCallback(() => {
    const elapsed = Date.now() - pressStartRef.current;
    if (stopRecRef.current) {
      stopRecRef.current();
      stopRecRef.current = null;
    }
    if (elapsed < 500) {
      setIsListening(false);
    }
  }, []);

  const runDemo = useCallback(() => {
    const step = demoIndex % DEMO_SENTENCES.length;
    const sentence = DEMO_SENTENCES[step];
    updateDialog(clearDialog(dialogRef.current));
    setPendingQuestion(null);
    setDemoIndex((prev) => (prev + 1) % DEMO_SENTENCES.length);
    handleText(sentence, { isDemo: true });
  }, [demoIndex, handleText, updateDialog]);

  const resetBill = useCallback(() => {
    speakEpochRef.current += 1;
    cancelSpeech();
    cancelListening();
    updateBill(INITIAL_BILL);
    prevBillRef.current = null;
    setHeardText('');
    setStatusMsg('');
    setInfoMsg('');
    setWhatsappUrl('');
    setShareInfo(null);
    setSpokenFallbackText('');
    setPendingQuestion(null);
    setShowTapGrid(false);
    updateDialog(createDialog());
    lastItemRef.current = null;
    setDemoIndex(0);
  }, [updateBill, updateDialog, cancelListening]);

  const shareReceipt = useCallback(async () => {
    if (!shareInfo) return;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: shareInfo.shopName,
          text: shareInfo.message,
          url: shareInfo.link,
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(shareInfo.link);
        setInfoMsg(lang === 'mr' ? 'पावती लिंक कॉपी झाली!' : lang === 'hi' ? 'रसीद लिंक कॉपी हो गई!' : 'Receipt link copied!');
      } catch {
        setInfoMsg(shareInfo.link);
      }
    }
  }, [shareInfo, lang]);

  const loadSampleShopData = useCallback(() => {
    const nextStore = loadSampleData(storeRef.current);
    setStore(nextStore);
    storeRef.current = nextStore;
    setInfoMsg(
      lang === 'mr'
        ? 'नमुना दुकान डेटा लोड झाला!'
        : lang === 'hi'
          ? 'सैंपल दुकान डेटा लोड हो गया!'
          : 'Sample shop data loaded (12 bills)!'
    );
  }, [lang, setStore]);

  const resetSampleShopData = useCallback(() => {
    const nextStore = clearSampleData(storeRef.current);
    setStore(nextStore);
    storeRef.current = nextStore;
    setInfoMsg(
      lang === 'mr'
        ? 'नमुना डेटा काढला.'
        : lang === 'hi'
          ? 'सैंपल डेटा हटाया गया।'
          : 'Sample data removed.'
    );
  }, [lang, setStore]);

  return {
    bill,
    heardText,
    statusMsg,
    infoMsg,
    spokenFallbackText,
    isListening,
    hasMic,
    pendingQuestion,
    showTapGrid,
    whatsappUrl,
    shareInfo,
    shareReceipt,
    hasSampleData: Boolean(store.sampleLoaded),
    loadSampleShopData,
    resetSampleShopData,
    demoStepLabel: `Demo ${demoIndex}/${DEMO_SENTENCES.length}`,
    handleText,
    confirmBill,
    readSummaryAloud,
    startListening,
    stopListening,
    runDemo,
    resetBill,
    removeItemById,
    selectFromTapGrid,
    closeTapGrid,
  };
}
