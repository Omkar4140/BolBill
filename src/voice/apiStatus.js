/**
 * apiStatus.js — fetches GET /api/status once and caches capabilities,
 * plus an optional ?debug=1 event log store for on-phone diagnostics.
 */

const DEFAULT_STATUS = { stt: false, tts: false, llm: false };

let cachedStatus = null;
let inflightPromise = null;
let lastStatusCode = null;
let lastRouteCodes = {};
let lastPath = 'unknown';

const MAX_LOGS = 60;
const debugLogs = [];
const listeners = new Set();

function notifyListeners() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  }
}

export function isDebugEnabled() {
  if (typeof window === 'undefined') return false;
  try {
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('debug') === '1') return true;
    return window.location.hash.includes('debug=1');
  } catch {
    return false;
  }
}

export function logDebug(tag, message) {
  const time = new Date().toISOString().slice(11, 23);
  debugLogs.push({ id: `${Date.now()}-${debugLogs.length}`, time, tag, message });
  if (debugLogs.length > MAX_LOGS) debugLogs.shift();
  notifyListeners();
}

export function setDebugPath(path) {
  lastPath = path;
  logDebug('path', path);
}

export function recordApiCode(route, code) {
  lastRouteCodes = { ...lastRouteCodes, [route]: code };
  logDebug('api', `${route} -> HTTP ${code}`);
}

export function clearDebugLogs() {
  debugLogs.length = 0;
  notifyListeners();
}

export function subscribeDebug(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getDebugSnapshot() {
  let sttFailedFlag = false;
  try {
    sttFailedFlag = typeof sessionStorage !== 'undefined' &&
      sessionStorage.getItem('bolbill_stt_failed') === '1';
  } catch {
    sttFailedFlag = false;
  }
  return {
    status: cachedStatus ?? DEFAULT_STATUS,
    statusLoaded: cachedStatus !== null,
    statusCode: lastStatusCode,
    routeCodes: lastRouteCodes,
    lastPath,
    sttFailedFlag,
    logs: [...debugLogs],
  };
}

/** Synchronous read of cached API status (returns null before first load). */
export function getCachedApiStatus() {
  return cachedStatus;
}

/** Fetches GET /api/status once on load and caches the result. */
export async function fetchApiStatus() {
  if (cachedStatus) return cachedStatus;
  if (inflightPromise) return inflightPromise;

  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    cachedStatus = { ...DEFAULT_STATUS };
    return cachedStatus;
  }

  inflightPromise = fetch('/api/status')
    .then(async (res) => {
      lastStatusCode = res.status;
      recordApiCode('/api/status', res.status);
      if (!res.ok) {
        cachedStatus = { ...DEFAULT_STATUS };
        return cachedStatus;
      }
      const data = await res.json();
      cachedStatus = {
        stt: Boolean(data?.stt),
        tts: Boolean(data?.tts),
        llm: Boolean(data?.llm),
      };
      logDebug('status', JSON.stringify(cachedStatus));
      return cachedStatus;
    })
    .catch((err) => {
      lastStatusCode = 'ERR';
      logDebug('status-err', err?.message || 'fetch failed');
      cachedStatus = { ...DEFAULT_STATUS };
      return cachedStatus;
    })
    .finally(() => {
      inflightPromise = null;
      notifyListeners();
    });

  return inflightPromise;
}

/** Reset cached status (for unit tests). */
export function _resetApiStatusForTests(mockStatus = null) {
  cachedStatus = mockStatus;
  inflightPromise = null;
  lastStatusCode = null;
  lastRouteCodes = {};
  lastPath = 'unknown';
  debugLogs.length = 0;
}
