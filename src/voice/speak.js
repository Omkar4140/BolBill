/**
 * speak.js — text-to-speech wrapper.
 *
 * speak(text, lang) → { usedFallback: boolean }
 *   text: Devanagari string to speak aloud
 *   lang: 'hi' | 'mr' | 'hinglish'
 *
 * Strategy:
 *   1. Try POST /api/tts (Sarvam Bulbul). On 200: play the returned WAV.
 *   2. On non-200 or any error: fall back to browser speechSynthesis.
 *
 * Voice selection (browser fallback):
 *   - For 'mr': prefer a Marathi (mr-IN) voice; fall back to Hindi.
 *   - For 'hi' / 'hinglish': use the best Hindi (hi-IN) voice.
 *   - If speechSynthesis is unavailable: no-op.
 *
 * Returns { usedFallback: boolean } — the caller shows the text on screen
 * when usedFallback is true (no native Marathi voice).
 */

import { fetchApiStatus, recordApiCode } from './apiStatus.js';

const LANG_CODE = {
  hi: 'hi-IN',
  mr: 'mr-IN',
  hinglish: 'hi-IN',
};

// ── Sarvam TTS attempt ───────────────────────────────────────────────────────
// Cached once /api/tts returns 503 or /api/status reports tts:false.
let serverTtsUnavailable = false;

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
    audio.addEventListener('ended', () => URL.revokeObjectURL(url));
    await audio.play();
    return true;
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
    return { usedFallback: true };
  }

  if (!text) return { usedFallback: false };

  window.speechSynthesis.cancel();

  let result = pickVoice(lang);

  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = LANG_CODE[lang] ?? 'hi-IN';
  utter.rate = 0.95;
  utter.pitch = 1;

  if (result?.voice) {
    utter.voice = result.voice;
  }

  const usedFallback = result?.usedFallback ?? false;

  const doSpeak = () => {
    if (!result?.voice) {
      result = pickVoice(lang);
      if (result?.voice) utter.voice = result.voice;
    }
    window.speechSynthesis.speak(utter);
  };

  if (window.speechSynthesis.getVoices().length === 0) {
    window.speechSynthesis.addEventListener('voiceschanged', doSpeak, { once: true });
  } else {
    doSpeak();
  }

  return { usedFallback };
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * speak(text, lang) → { usedFallback: boolean }
 * Tries /api/tts first; falls back to browser speechSynthesis on failure.
 * usedFallback is true only when the browser fallback used a non-Marathi voice.
 */
export async function speak(text, lang) {
  if (!text) return { usedFallback: false };

  const serverOk = await tryServerTTS(text, lang);
  if (serverOk) return { usedFallback: false };

  return browserSpeak(text, lang);
}
