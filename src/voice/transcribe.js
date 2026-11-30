/**
 * transcribe.js — hold-to-talk speech-to-text wrapper.
 * Uses MediaRecorder + POST /api/stt (Sarvam Saaras) when available,
 * and falls back to the browser Web Speech API on any error or 503.
 *
 * Keeps the single transcribe(lang, onResult, onError) → stop() interface.
 *
 * lang: 'hi' | 'mr' | 'hinglish'
 * onResult(text: string): called once with the final transcript
 * onError(msg: string): called with a user-visible error message in the
 *   current language (messages must be shown by the caller, not spoken here)
 *
 * Usage (hold-to-talk):
 *   const stop = transcribe(lang, onResult, onError);   // mousedown / touchstart
 *   stop();                                              // mouseup / touchend
 */

const SPEECH_LANG = {
  hi: 'hi-IN',
  mr: 'mr-IN',
  hinglish: 'hi-IN',
};

const MIN_HOLD_MS = 500;
const MAX_HOLD_MS = 30000; // Sarvam REST STT limit: 30 seconds

const hasWebSpeech = typeof window !== 'undefined' &&
  !!(window.SpeechRecognition || window.webkitSpeechRecognition);

const hasMediaRecorder = typeof window !== 'undefined' &&
  typeof window.MediaRecorder !== 'undefined' &&
  !!navigator?.mediaDevices?.getUserMedia;

/** True when the browser supports MediaRecorder or Web Speech API recognition. */
export const hasSpeechSupport = hasMediaRecorder || hasWebSpeech;

// Cached once /api/stt returns 503 (key not set) so subsequent holds go straight to Web Speech.
let serverSttUnavailable = false;

const ERROR_MESSAGES = {
  'not-allowed': {
    hi: 'माइक बंद है। नीचे लिखकर बिल बनाएं।',
    mr: 'माइक बंद आहे. खाली लिहून बिल बनवा.',
    hinglish: 'Mic band hai. Neeche likhkar bill banayein.',
  },
  network: {
    hi: 'इंटरनेट नहीं है। माइक काम नहीं करेगा।',
    mr: 'इंटरनेट नाही. माइक काम करणार नाही.',
    hinglish: 'Internet nahi hai. Mic kaam nahi karega.',
  },
  default: {
    hi: 'आवाज़ साफ़ नहीं आई, फिर से बोलिए।',
    mr: 'आवाज नीट आला नाही, पुन्हा बोला.',
    hinglish: 'Awaaz saaf nahi aayi, phir se boliye.',
  },
};

function getErrorMsg(errorCode, lang) {
  const map = ERROR_MESSAGES[errorCode] ?? ERROR_MESSAGES.default;
  return map[lang] ?? map.hinglish;
}

function pickSupportedMimeType() {
  if (typeof window === 'undefined' || !window.MediaRecorder?.isTypeSupported) {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  return candidates.find((type) => window.MediaRecorder.isTypeSupported(type)) || '';
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

// ── Web Speech API fallback ───────────────────────────────────────────────────

function startWebSpeech(lang, onResult, onError, { skipMinHoldCheck = false } = {}) {
  if (!hasWebSpeech) {
    const code = typeof navigator !== 'undefined' && navigator.onLine === false ? 'network' : 'default';
    onError(getErrorMsg(code, lang));
    return () => {};
  }

  const SpeechRecognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;

  const rec = new SpeechRecognition();
  rec.lang = SPEECH_LANG[lang] ?? 'hi-IN';
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.continuous = false;

  let startTime = Date.now();
  let finished = false;
  let finalTranscript = '';

  rec.onstart = () => {
    startTime = Date.now();
  };

  rec.onresult = (event) => {
    finalTranscript = event.results[0]?.[0]?.transcript ?? '';
  };

  rec.onerror = (event) => {
    if (finished) return;
    finished = true;
    onError(getErrorMsg(event.error, lang));
  };

  rec.onend = () => {
    if (finished) return;
    finished = true;
    const elapsed = Date.now() - startTime;
    if (!skipMinHoldCheck && elapsed < MIN_HOLD_MS) {
      return;
    }
    onResult(finalTranscript);
  };

  try {
    rec.start();
  } catch {
    onError(getErrorMsg('default', lang));
    return () => {};
  }

  return function stopWebSpeech() {
    try {
      rec.stop();
    } catch {
      // already stopped — ignore
    }
  };
}

// ── MediaRecorder + /api/stt ──────────────────────────────────────────────────

async function sendToStt(blob, mimeType, lang, durationMs) {
  const buffer = await blob.arrayBuffer();
  const audio = arrayBufferToBase64(buffer);
  const res = await fetch('/api/stt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audio, mimeType, lang, durationMs }),
  });

  if (res.status === 503) {
    serverSttUnavailable = true;
    throw new Error('stt-key-not-set');
  }
  if (!res.ok) {
    throw new Error(`stt-http-${res.status}`);
  }

  const data = await res.json();
  return typeof data?.transcript === 'string' ? data.transcript : '';
}

function startMediaRecorder(lang, onResult, onError) {
  let active = true;
  let recorder = null;
  let stream = null;
  let maxTimer = null;
  let startTime = Date.now();
  let fallbackStop = null;
  const chunks = [];

  const cleanupStream = () => {
    if (maxTimer) {
      clearTimeout(maxTimer);
      maxTimer = null;
    }
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
  };

  const fallbackToWebSpeech = () => {
    if (hasWebSpeech) {
      fallbackStop = startWebSpeech(lang, onResult, onError, { skipMinHoldCheck: true });
    } else {
      const code = typeof navigator !== 'undefined' && navigator.onLine === false ? 'network' : 'default';
      onError(getErrorMsg(code, lang));
    }
  };

  navigator.mediaDevices.getUserMedia({ audio: true })
    .then((mediaStream) => {
      if (!active) {
        mediaStream.getTracks().forEach((track) => track.stop());
        return;
      }

      stream = mediaStream;
      startTime = Date.now();
      const mimeType = pickSupportedMimeType();

      try {
        recorder = mimeType
          ? new window.MediaRecorder(stream, { mimeType })
          : new window.MediaRecorder(stream);
      } catch {
        cleanupStream();
        fallbackToWebSpeech();
        return;
      }

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onerror = () => {
        cleanupStream();
        fallbackToWebSpeech();
      };

      recorder.onstop = async () => {
        const elapsed = Date.now() - startTime;
        const resolvedMime = recorder?.mimeType || mimeType || 'audio/webm';
        cleanupStream();

        if (elapsed < MIN_HOLD_MS) {
          return;
        }

        const blob = new Blob(chunks, { type: resolvedMime });
        if (!blob.size) {
          fallbackToWebSpeech();
          return;
        }

        try {
          const transcript = await sendToStt(blob, resolvedMime, lang, elapsed);
          onResult(transcript);
        } catch {
          fallbackToWebSpeech();
        }
      };

      recorder.start();
      maxTimer = setTimeout(() => {
        if (recorder && recorder.state === 'recording') {
          recorder.stop();
        }
      }, MAX_HOLD_MS);
    })
    .catch((err) => {
      cleanupStream();
      if (!active) return;
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        onError(getErrorMsg('not-allowed', lang));
        return;
      }
      fallbackToWebSpeech();
    });

  return function stopMediaRecorder() {
    active = false;
    if (fallbackStop) {
      fallbackStop();
      return;
    }
    if (recorder && recorder.state === 'recording') {
      try {
        recorder.stop();
      } catch {
        cleanupStream();
      }
    } else if (Date.now() - startTime < MIN_HOLD_MS) {
      cleanupStream();
    }
  };
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * transcribe(lang, onResult, onError) → stop()
 * Records via MediaRecorder while held and sends audio to /api/stt.
 * Falls back to Web Speech API on any error or 503.
 */
export function transcribe(lang, onResult, onError) {
  if (!hasSpeechSupport) {
    onError(getErrorMsg('default', lang));
    return () => {};
  }

  if (hasMediaRecorder && !serverSttUnavailable) {
    return startMediaRecorder(lang, onResult, onError);
  }

  return startWebSpeech(lang, onResult, onError);
}
