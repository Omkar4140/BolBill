/**
 * speak.js — text-to-speech wrapper.
 *
 * speak(text, lang) → Promise<{ usedFallback: boolean }>
 *   Resolves only AFTER speech finishes playing (onend/onended) or errors out,
 *   so hands-free auto-listening never starts while the app is speaking.
 */

import { fetchApiStatus, recordApiCode } from './apiStatus.js';

const LANG_CODE = {
  hi: 'hi-IN',
  mr: 'mr-IN',
  hinglish: 'hi-IN',
};

// Cached once /api/tts returns 503 or /api/status reports tts:false.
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

// ── Sarvam TTS attempt ───────────────────────────────────────────────────────

async function tryServerTTS(text, lang) {
  if (typeof window === 'undefined' || serverTtsUnavailable) return false;
  const status = await fetchApiStatus();
  if (!status.tts) return false;

  try {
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

    const blob = new Blob([arrayBuf], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    activeAudio = audio;

    return await new Promise((resolve) => {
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

    // Chrome safety timer in case speechSynthesis never fires onend/onerror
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
      // Don't hang if voiceschanged never fires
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
