/**
 * speak.js — text-to-speech wrapper with cost control and audio caching.
 *
 * - Uses Sarvam TTS only for replies under 150 characters; longer replies use browser TTS.
 * - Caches Sarvam WAV audio by (lang + text) in memory and the browser Cache API.
 * - Tracks characters sent to /api/tts per day in localStorage.
 * - Resolves its Promise after playback finishes (or on error).
 */

import { fetchApiStatus, recordApiCode, recordTtsChars, logDebug } from './apiStatus.js';

const LANG_CODE = {
  hi: 'hi-IN',
  mr: 'mr-IN',
  hinglish: 'hi-IN',
};

const MAX_SARVAM_TTS_CHARS = 150;
const TTS_CACHE_NAME = 'bolbill-tts-v1';

// In-memory audio cache: Map<string, ArrayBuffer>
const memoryTtsCache = new Map();

let serverTtsUnavailable = false;
let activeAudio = null;
let pendingResolve = null;

function settlePending(val = { usedFallback: false }) {
  if (pendingResolve) {
    const res = pendingResolve;
    pendingResolve = null;
    res(val);
  }
}

export function cancelSpeech() {
  if (activeAudio) {
    try {
      activeAudio.pause();
    } catch {
      // ignore
    }
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  settlePending({ usedFallback: false });
}

function cacheRequestUrl(key) {
  return `https://bolbill.local/__tts_cache__/${encodeURIComponent(key)}`;
}

async function readCachedAudio(key) {
  if (memoryTtsCache.has(key)) {
    return memoryTtsCache.get(key);
  }
  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(TTS_CACHE_NAME);
      const match = await cache.match(cacheRequestUrl(key));
      if (match) {
        const buf = await match.arrayBuffer();
        if (buf.byteLength) {
          memoryTtsCache.set(key, buf);
          return buf;
        }
      }
    }
  } catch {
    // Cache API unavailable
  }
  return null;
}

async function writeCachedAudio(key, arrayBuf) {
  memoryTtsCache.set(key, arrayBuf);
  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(TTS_CACHE_NAME);
      await cache.put(
        cacheRequestUrl(key),
        new Response(arrayBuf.slice(0), { headers: { 'Content-Type': 'audio/wav' } })
      );
    }
  } catch {
    // ignore Cache API write failures
  }
}

function playAudioBuffer(arrayBuf) {
  const blob = new Blob([arrayBuf], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  activeAudio = audio;

  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      if (activeAudio === audio) activeAudio = null;
      URL.revokeObjectURL(url);
      resolve(ok);
    };
    audio.addEventListener('ended', () => done(true), { once: true });
    audio.addEventListener('error', () => done(false), { once: true });
    audio.play().catch(() => done(false));
  });
}

// ── Sarvam TTS attempt ───────────────────────────────────────────────────────

async function tryServerTTS(text, lang) {
  if (typeof window === 'undefined' || serverTtsUnavailable) return false;
  if (text.length >= MAX_SARVAM_TTS_CHARS) {
    logDebug('tts-skip', `len=${text.length} >= ${MAX_SARVAM_TTS_CHARS}, using browser TTS`);
    return false;
  }

  const status = await fetchApiStatus();
  if (!status.tts) return false;

  const cacheKey = `${lang}:${text}`;
  const cachedBuf = await readCachedAudio(cacheKey);
  if (cachedBuf) {
    logDebug('tts-cache-hit', `${text.length} chars`);
    return playAudioBuffer(cachedBuf);
  }

  try {
    recordTtsChars(text.length);
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang }),
    });
    recordApiCode('/api/tts', res.status);
    if (res.status === 503) {
      serverTtsUnavailable = true;
      return false;
    }
    if (!res.ok) return false;

    const arrayBuf = await res.arrayBuffer();
    if (!arrayBuf.byteLength) return false;

    await writeCachedAudio(cacheKey, arrayBuf);
    return await playAudioBuffer(arrayBuf);
  } catch {
    return false;
  }
}

// ── Browser speechSynthesis fallback ────────────────────────────────────────

function pickVoice(lang) {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null;

  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const target = LANG_CODE[lang] ?? 'hi-IN';
  const fallback = 'hi-IN';

  const exact = voices.find((v) => v.lang === target);
  if (exact) return { voice: exact, usedFallback: false };

  const prefix = voices.find((v) => v.lang.startsWith(target.split('-')[0]));
  if (prefix) return { voice: prefix, usedFallback: lang === 'mr' };

  const fallbackVoice = voices.find((v) => v.lang === fallback || v.lang.startsWith('hi'));
  if (fallbackVoice) return { voice: fallbackVoice, usedFallback: lang === 'mr' };

  return { voice: null, usedFallback: lang === 'mr' };
}

function browserSpeak(text, lang) {
  if (typeof window === 'undefined' || !window.speechSynthesis) {
    return Promise.resolve({ usedFallback: true });
  }

  if (!text) return Promise.resolve({ usedFallback: false });

  cancelSpeech();

  let result = pickVoice(lang);
  const usedFallback = result?.usedFallback ?? false;

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(safetyTimer);
      if (pendingResolve === finish) pendingResolve = null;
      resolve({ usedFallback });
    };
    pendingResolve = finish;

    const safetyMs = Math.max(4000, Math.min(18000, text.length * 160));
    const safetyTimer = setTimeout(finish, safetyMs);

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = LANG_CODE[lang] ?? 'hi-IN';
    utter.rate = 0.95;
    utter.pitch = 1;

    if (result?.voice) {
      utter.voice = result.voice;
    }

    utter.onend = finish;
    utter.onerror = finish;

    const doSpeak = () => {
      if (settled) return;
      if (!result?.voice) {
        result = pickVoice(lang);
        if (result?.voice) utter.voice = result.voice;
      }
      try {
        window.speechSynthesis.speak(utter);
      } catch {
        finish();
      }
    };

    if (window.speechSynthesis.getVoices().length === 0) {
      window.speechSynthesis.addEventListener('voiceschanged', doSpeak, { once: true });
      setTimeout(doSpeak, 150);
    } else {
      doSpeak();
    }
  });
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * speak(text, lang) → Promise<{ usedFallback: boolean }>
 * Resolves after Sarvam audio or browser speechSynthesis finishes (or errors).
 */
export async function speak(text, lang) {
  if (!text) return { usedFallback: false };

  cancelSpeech();
  const serverOk = await tryServerTTS(text, lang);
  if (serverOk) return { usedFallback: false };

  return browserSpeak(text, lang);
}

/** Clear in-memory TTS cache (for unit tests). */
export function _clearTtsCacheForTests() {
  memoryTtsCache.clear();
  serverTtsUnavailable = false;
}
