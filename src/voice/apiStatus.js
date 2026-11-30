/**
 * apiStatus.js — fetches GET /api/status once and caches capabilities,
 * tracks per-day Sarvam STT/TTS usage in localStorage, and stores ?debug=1 logs.
 */

const DEFAULT_STATUS = { stt: false, tts: false, llm: false };
const USAGE_KEY = 'bolbill_usage_v1';
const STT_COOLDOWN_KEY = 'bolbill_stt_cooldown_until';

let cachedStatus = null;
let inflightPromise = null;
let lastStatusCode = null;
let lastRouteCodes = {};
let lastPath = 'unknown';
let lastSttModel = '';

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

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

export function getDailyUsage() {
  const today = todayKey();
  const empty = { date: today, sttSeconds: 0, ttsChars: 0 };
  try {
    if (typeof localStorage === 'undefined') return empty;
    const parsed = JSON.parse(localStorage.getItem(USAGE_KEY) || '{}');
    if (parsed.date !== today) return empty;
    return {
      date: today,
      sttSeconds: Number(parsed.sttSeconds) || 0,
      ttsChars: Number(parsed.ttsChars) || 0,
    };
  } catch {
    return empty;
  }
}

function saveDailyUsage(usage) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(USAGE_KEY, JSON.stringify(usage));
    }
  } catch {
    // ignore storage errors
  }
  notifyListeners();
}

export function recordSttSeconds(seconds) {
  const sec = Math.max(0, Number(seconds) || 0);
  if (!sec) return;
  const cur = getDailyUsage();
  cur.sttSeconds = Math.round((cur.sttSeconds + sec) * 10) / 10;
  saveDailyUsage(cur);
}

export function recordTtsChars(chars) {
  const count = Math.max(0, Math.round(Number(chars) || 0));
  if (!count) return;
  const cur = getDailyUsage();
  cur.ttsChars += count;
  saveDailyUsage(cur);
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

export function setLastSttModel(model) {
  lastSttModel = model || '';
  if (model) logDebug('stt-model', model);
  notifyListeners();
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
  let cooldownRemainingSec = 0;
  try {
    if (typeof sessionStorage !== 'undefined') {
      const until = Number(sessionStorage.getItem(STT_COOLDOWN_KEY) || 0);
      if (until > Date.now()) {
        cooldownRemainingSec = Math.ceil((until - Date.now()) / 1000);
      }
    }
  } catch {
    cooldownRemainingSec = 0;
  }
  return {
    status: cachedStatus ?? DEFAULT_STATUS,
    statusLoaded: cachedStatus !== null,
    statusCode: lastStatusCode,
    routeCodes: lastRouteCodes,
    lastPath,
    lastSttModel,
    cooldownRemainingSec,
    usage: getDailyUsage(),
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

/** Reset cached status & logs (for unit tests). */
export function _resetApiStatusForTests(mockStatus = null) {
  cachedStatus = mockStatus;
  inflightPromise = null;
  lastStatusCode = null;
  lastRouteCodes = {};
  lastPath = 'unknown';
  lastSttModel = '';
  debugLogs.length = 0;
}
