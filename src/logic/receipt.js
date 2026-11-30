/**
 * receipt.js — self-contained UTF-8 base64url receipt encoder & decoder (no browser APIs required).
 *
 * Compact schema:
 * {
 *   v: 1,
 *   sn: shopName,
 *   sa: address,
 *   sp: phone,
 *   sg: gstin (optional),
 *   dt: ISO date/time,
 *   bn: billNumber,
 *   cn: customerName (optional),
 *   ln: lang,
 *   it: [{ e: englishName, l: localName, q: qty, u: unit, p: price, t: lineTotal }],
 *   tot: total,
 *   pm: paymentMode ('cash' | 'udhaar'),
 *   ba: string[] (up to 3 "buy again" item names)
 * }
 */

const DEFAULT_MAX_ENCODED_LEN = 1740; // keeps full {origin}/#/r/<payload> under ~1800 chars

function utf8ToBase64Url(str) {
  let b64;
  if (typeof Buffer !== 'undefined') {
    b64 = Buffer.from(str, 'utf8').toString('base64');
  } else {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    b64 = btoa(binary);
  }
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUtf8(b64u) {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/') +
    '==='.slice((b64u.length + 3) % 4);

  if (typeof Buffer !== 'undefined') {
    return Buffer.from(padded, 'base64').toString('utf8');
  }
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function shortenText(val, maxChars) {
  if (typeof val !== 'string') return '';
  if (val.length <= maxChars) return val;
  return `${val.slice(0, Math.max(1, maxChars - 1))}…`;
}

function encodeRaw(obj) {
  return utf8ToBase64Url(JSON.stringify(obj));
}

function cloneWithoutBuyAgain(receipt) {
  const next = { ...receipt };
  if ('ba' in next) next.ba = [];
  if ('buyAgain' in next) next.buyAgain = [];
  return next;
}

const SHORT_UNITS = {
  packet: 'pkt',
  piece: 'pc',
  dozen: 'dz',
  litre: 'L',
  gram: 'g',
};

function shortenReceiptItems(receipt, maxNameLen, { dropLocal = false, truncateMeta = false, maxItems = Infinity } = {}) {
  const next = { ...receipt };
  if (Array.isArray(next.it)) {
    const slice = maxItems < next.it.length ? next.it.slice(0, maxItems) : next.it;
    next.it = slice.map((item) => {
      const e = shortenText(item.e || '', maxNameLen);
      const out = { ...item, e };
      if (dropLocal) {
        delete out.l;
        if (out.u && SHORT_UNITS[out.u]) out.u = SHORT_UNITS[out.u];
      } else {
        const rawL = shortenText(item.l || '', maxNameLen);
        if (!rawL || rawL === e) delete out.l;
        else out.l = rawL;
      }
      return out;
    });
    if (maxItems < receipt.it.length) {
      const restCount = receipt.it.length - maxItems;
      const restTotal = receipt.it.slice(maxItems).reduce((s, x) => s + (x.t || 0), 0);
      next.it.push({ e: `+${restCount} more`, q: restCount, u: 'it', p: restTotal, t: restTotal });
    }
  }
  if (Array.isArray(next.items)) {
    next.items = next.items.map((item) => ({
      ...item,
      name: shortenText(item.name || '', maxNameLen),
      localName: shortenText(item.localName || '', maxNameLen),
    }));
  }
  if (truncateMeta) {
    if (next.sa) next.sa = shortenText(next.sa, 24);
    if (next.cn) next.cn = shortenText(next.cn, 18);
  }
  return next;
}

/**
 * Encode receipt object to UTF-8 safe base64url string.
 * Length guard (~1800 chars full link): drops buy-again first, then shortens names.
 */
export function encodeReceipt(receipt, { maxLength = DEFAULT_MAX_ENCODED_LEN } = {}) {
  if (!receipt || typeof receipt !== 'object') return '';

  let encoded = encodeRaw(receipt);
  if (encoded.length <= maxLength) return encoded;

  // Step 1: drop buy-again list first
  const noBuyAgain = cloneWithoutBuyAgain(receipt);
  encoded = encodeRaw(noBuyAgain);
  if (encoded.length <= maxLength) return encoded;

  // Step 2: progressively shorten item names, then drop redundant local names / truncate
  const stages = [
    [18, { dropLocal: false, truncateMeta: false }],
    [12, { dropLocal: false, truncateMeta: true }],
    [10, { dropLocal: true, truncateMeta: true }],
    [6, { dropLocal: true, truncateMeta: true }],
    [8, { dropLocal: true, truncateMeta: true, maxItems: 20 }],
    [6, { dropLocal: true, truncateMeta: true, maxItems: 12 }],
  ];
  for (const [maxNameLen, opts] of stages) {
    const shrunk = shortenReceiptItems(noBuyAgain, maxNameLen, opts);
    encoded = encodeRaw(shrunk);
    if (encoded.length <= maxLength) return encoded;
  }

  return encoded;
}

/**
 * Decode UTF-8 base64url receipt string back to an object, or null on invalid input.
 */
export function decodeReceipt(str) {
  if (typeof str !== 'string' || !str.trim()) return null;
  try {
    const clean = str.trim().replace(/^#?\/r\//, '');
    const json = base64UrlToUtf8(clean);
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function localItemName(item, lang) {
  if (lang === 'mr') return item.marathi || item.hindi || item.name || '';
  if (lang === 'hi') return item.hindi || item.name || '';
  return item.hindi || item.name || '';
}

/**
 * Build a compact receipt payload object from a confirmed sale & shop profile.
 */
export function buildReceiptObject({
  sale,
  shopProfile = {},
  customer = '',
  lang = 'hinglish',
  buyAgain = [],
} = {}) {
  const items = (sale?.items || []).map((it) => {
    const e = it.english || it.name || '';
    const l = localItemName(it, lang);
    const row = {
      e,
      q: it.qty ?? 1,
      u: it.unit ?? 'piece',
      p: it.price ?? 0,
      t: it.subtotal ?? 0,
    };
    if (l && l !== e) row.l = l;
    return row;
  });

  const payload = {
    v: 1,
    sn: (shopProfile?.shopName || '').trim() || 'My Kirana Store',
    dt: sale?.timestamp || new Date().toISOString(),
    bn: sale?.id || `bill-${Date.now()}`,
    ln: lang,
    it: items,
    tot: sale?.total ?? 0,
    pm: sale?.paymentMode || 'cash',
  };

  if (shopProfile?.address?.trim()) payload.sa = shopProfile.address.trim();
  if (shopProfile?.phone?.trim()) payload.sp = shopProfile.phone.trim();
  if (shopProfile?.gstin?.trim()) payload.sg = shopProfile.gstin.trim();
  const cust = (customer || sale?.customer || '').trim();
  if (cust) payload.cn = cust;
  if (Array.isArray(buyAgain) && buyAgain.length > 0) {
    payload.ba = buyAgain.slice(0, 3);
  }

  return payload;
}

export function buildReceiptLink(bill, customer, options = {}) {
  const origin = options.origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  const receiptObj = buildReceiptObject({
    sale: bill,
    shopProfile: options.shopProfile,
    customer,
    lang: options.lang || 'hinglish',
    buyAgain: options.buyAgain || [],
  });
  const encoded = encodeReceipt(receiptObj);
  return `${origin}/#/r/${encoded}`;
}

/**
 * Build a localized WhatsApp/share message containing greeting, shop name,
 * total, the {origin}/#/r/<payload> link, and optional buy-again line.
 */
export function buildShareMessage(bill, customer, options = {}) {
  const lang = options.lang || 'hinglish';
  const shopName = (options.shopProfile?.shopName || '').trim() || 'My Kirana Store';
  const cust = (customer || bill?.customer || '').trim();
  const total = bill?.total ?? 0;
  const buyAgain = Array.isArray(options.buyAgain) ? options.buyAgain.slice(0, 3) : [];
  const link = options.link || buildReceiptLink(bill, cust, options);

  const custPart = cust ? ` ${cust}` : '';
  const buyAgainStr = buyAgain.join(', ');

  if (lang === 'hi') {
    const base = `नमस्ते${custPart}! ${shopName} से आपका बिल: ₹${total}\nरसीद देखें: ${link}`;
    return buyAgainStr ? `${base}\nपहले लिए गए सामान: ${buyAgainStr}` : base;
  }

  if (lang === 'mr') {
    const base = `नमस्कार${custPart}! ${shopName} कडून तुमचे बिल: ₹${total}\nपावती पहा: ${link}`;
    return buyAgainStr ? `${base}\nआधी घेतलेले सामान: ${buyAgainStr}` : base;
  }

  const base = `Namaste${custPart}! ${shopName} se aapka bill: ₹${total}\nReceipt dekhein: ${link}`;
  return buyAgainStr ? `${base}\nPehle liye gaye items: ${buyAgainStr}` : base;
}
