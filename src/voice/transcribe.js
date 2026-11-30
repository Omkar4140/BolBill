/**
 * transcribe.js — hold-to-talk speech-to-text wrapper.
 *
 * Chooses ONE capture path at press time (never both):
 *   1. MediaRecorder + POST /api/stt when /api/status says stt:true and no prior failure this session.
 *   2. Web Speech API otherwise (created & started synchronously inside pointerdown).
 *
 * Keeps compatible signature:
 *   transcribe(lang, onResult, onError, onInterim, onStart, onNotice) → stop()
 */

import {
  getCachedApiStatus,
  logDebug,
  recordApiCode,
  setDebugPath,
  setLastSttModel,
  recordSttSeconds,
} from './apiStatus.js';

const SPEECH_LANG = {
  hi: 'hi-IN',
  mr: 'mr-IN',
  hinglish: 'hi-IN',
};

const MIN_HOLD_MS = 500;
const MAX_SARVAM_HOLD_MS = 10000; // Cost cap: max 10 seconds per Sarvam STT recording
const FINAL_WAIT_MS = 2000;
const STT_COOLDOWN_KEY = 'bolbill_stt_cooldown_until';
const STT_COOLDOWN_MS = 5 * 60 * 1000; // 5-minute cooldown after /api/stt failure

function checkWebSpeech() {
  return typeof window !== 'undefined' &&
    !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

function checkMediaRecorder() {
  return typeof window !== 'undefined' &&
    typeof window.MediaRecorder !== 'undefined' &&
    !!navigator?.mediaDevices?.getUserMedia;
}

export function hasSttCooldown() {
  try {
    if (typeof sessionStorage === 'undefined') return false;
    const until = Number(sessionStorage.getItem(STT_COOLDOWN_KEY) || 0);
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}

function startSttCooldown() {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(STT_COOLDOWN_KEY, String(Date.now() + STT_COOLDOWN_MS));
    }
  } catch {
    // ignore storage errors
  }
}

/** True when the browser can capture speech via Web Speech or configured Sarvam STT. */
export function isMicAvailable() {
  const status = getCachedApiStatus();
  if (status?.stt && !hasSttCooldown() && checkMediaRecorder()) {
    return true;
  }
  return checkWebSpeech();
}

export const hasSpeechSupport = checkMediaRecorder() || checkWebSpeech();

const ERROR_MESSAGES = {
  'not-allowed': {
    hi: 'माइक बंद है। नीचे लिखकर बिल बनाएं।',
    mr: 'माइक बंद आहे. खाली लिहून बिल बनवा.',
    hinglish: 'Mic band hai. Neeche likhkar bill banayein.',
  },
  'no-speech': {
    hi: 'आवाज़ नहीं सुनाई दी, फिर से दबाकर बोलिए।',
    mr: 'आवाज ऐकू आला नाही, पुन्हा दाबून बोला.',
    hinglish: 'Awaaz nahi sunai di, phir se dabakar boliye.',
  },
  'audio-capture': {
    hi: 'माइक चालू नहीं हो सका। किसी और ऐप में बंद करें।',
    mr: 'माइक सुरू होऊ शकला नाही. दुसऱ्या अ‍ॅपमधून बंद करा.',
    hinglish: 'Mic start nahi ho saka. Hardware check karein.',
  },
  network: {
    hi: 'इंटरनेट नहीं है। माइक काम नहीं करेगा।',
    mr: 'इंटरनेट नाही. माइक काम करणार नाही.',
    hinglish: 'Internet nahi hai. Mic kaam nahi karega.',
  },
  'language-not-supported': {
    hi: 'इस ब्राउज़र में यह भाषा सपोर्ट नहीं है। नीचे लिखें।',
    mr: 'या ब्राउझरमध्ये ही भाषा सपोर्ट नाही. खाली लिहा.',
    hinglish: 'Is browser mein yeh language supported nahi hai.',
  },
  'stt-failed': {
    hi: 'सर्वर आवाज़ नहीं पढ़ सका। अगली बार ब्राउज़र माइक चलेगा।',
    mr: 'सर्व्हर आवाज वाचू शकला नाही. पुढच्या वेळी ब्राउझर माइक चालेल.',
    hinglish: 'Server awaaz nahi padh saka. Agli baar browser mic chalega.',
  },
  default: {
    hi: 'आवाज़ साफ़ नहीं आई, फिर से बोलिए।',
    mr: 'आवाज नीट आला नाही, पुन्हा बोला.',
    hinglish: 'Awaaz saaf nahi aayi, phir se boliye.',
  },
};

const MR_FALLBACK_NOTICE = 'मराठी आवाज सपोर्ट नाही / मिळाला नाही — हिंदी (hi-IN) वापरत आहे.';

function getErrorMsg(errorCode, lang) {
  const normalized = errorCode === 'service-not-allowed' ? 'not-allowed' : errorCode;
  const map = ERROR_MESSAGES[normalized] ?? ERROR_MESSAGES.default;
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

// ── Path A: Web Speech API only (synchronous start inside pointerdown) ────────

function startWebSpeech(lang, onResult, onError, onInterim, onStart, onNotice, options = {}) {
  const { autoMode = false, silenceTimeoutMs = 8000, onTimeout = null } = options;

  if (!checkWebSpeech()) {
    const code = typeof navigator !== 'undefined' && navigator.onLine === false
      ? 'network'
      : 'language-not-supported';
    const msg = getErrorMsg(code, lang);
    logDebug('ws-unsupported', msg);
    onError(msg);
    return () => {};
  }

  setDebugPath(autoMode ? 'webspeech-auto' : 'webspeech');
  const SpeechRecognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;

  let activeLang = SPEECH_LANG[lang] ?? 'hi-IN';
  let triedHindiFallback = false;
  let held = !autoMode;
  let finished = false;
  let audioStarted = false;
  let restarting = false;
  let waitingHindiRetry = false;
  const pressTime = Date.now();

  let accumulatedFinal = '';
  let sessionFinal = '';
  let latestInterim = '';
  let pendingError = null;
  let releaseTimer = null;
  let silenceTimer = null;
  let currentRec = null;

  const clearReleaseTimer = () => {
    if (releaseTimer) {
      clearTimeout(releaseTimer);
      releaseTimer = null;
    }
  };

  const clearSilenceTimer = () => {
    if (silenceTimer) {
      clearTimeout(silenceTimer);
      silenceTimer = null;
    }
  };

  const armSilenceTimer = () => {
    if (!autoMode || finished) return;
    clearSilenceTimer();
    silenceTimer = setTimeout(() => {
      if (finished) return;
      logDebug('auto-silence-timeout', `${silenceTimeoutMs}ms`);
      const bestText = [accumulatedFinal, sessionFinal, latestInterim].filter(Boolean).join(' ').trim();
      finished = true;
      clearReleaseTimer();
      try {
        currentRec?.abort?.();
      } catch {
        // ignore
      }
      if (bestText) {
        onResult(bestText);
      } else {
        onTimeout?.();
      }
    }, silenceTimeoutMs);
  };

  const finishSuccess = (text) => {
    if (finished) return;
    finished = true;
    clearReleaseTimer();
    clearSilenceTimer();
    logDebug('ws-result', `"${text}"`);
    onResult(text);
  };

  const finishTimeout = () => {
    if (finished) return;
    finished = true;
    clearReleaseTimer();
    clearSilenceTimer();
    logDebug('ws-timeout-silent', 'no speech in auto mode');
    onTimeout?.();
  };

  const finishError = (code) => {
    if (finished) return;
    finished = true;
    clearReleaseTimer();
    clearSilenceTimer();
    const msg = getErrorMsg(code, lang);
    logDebug('ws-error', `${code}: ${msg}`);
    onError(msg);
  };

  const spawnRecognition = (targetLang) => {
    if (finished) return false;
    restarting = false;
    sessionFinal = '';
    latestInterim = '';

    const rec = new SpeechRecognition();
    rec.lang = targetLang;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.continuous = false;
    currentRec = rec;

    rec.onaudiostart = () => {
      logDebug('ws-audiostart', targetLang);
      if (!finished && !audioStarted) {
        audioStarted = true;
        onStart?.();
        armSilenceTimer();
      }
    };

    rec.onresult = (event) => {
      let curFinal = '';
      let curInterim = '';
      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        const txt = (res[0]?.transcript ?? '').trim();
        if (!txt) continue;
        if (res.isFinal) {
          curFinal += (curFinal ? ' ' : '') + txt;
        } else {
          curInterim += (curInterim ? ' ' : '') + txt;
        }
      }

      sessionFinal = curFinal;
      latestInterim = curInterim;
      const liveText = [accumulatedFinal, sessionFinal, latestInterim]
        .filter(Boolean)
        .join(' ')
        .trim();

      if (liveText) {
        logDebug('ws-interim', liveText);
        onInterim?.(liveText);
        if (autoMode) armSilenceTimer();
      }

      if (!held && sessionFinal) {
        const combined = [accumulatedFinal, sessionFinal].filter(Boolean).join(' ').trim();
        try {
          rec.abort?.();
        } catch {
          // ignore
        }
        finishSuccess(combined);
      }
    };

    rec.onerror = (event) => {
      const code = event?.error || 'default';
      logDebug('ws-onerror', `${code} (${targetLang})`);
      if (finished) return;

      if (code === 'language-not-supported' && lang === 'mr' && targetLang === 'mr-IN' && !triedHindiFallback) {
        triedHindiFallback = true;
        activeLang = 'hi-IN';
        restarting = true;
        logDebug('mr-fallback', 'language-not-supported -> hi-IN');
        onNotice?.(MR_FALLBACK_NOTICE);
        return;
      }

      if (code === 'no-speech' && held) {
        // Keep listening while button is held; onend will restart cleanly.
        return;
      }

      if (code === 'no-speech' && autoMode) {
        finishTimeout();
        return;
      }

      if (code === 'aborted' && (restarting || !held)) {
        return;
      }

      if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture' || code === 'network' || code === 'language-not-supported') {
        finishError(code);
        return;
      }

      pendingError = code;
    };

    rec.onend = () => {
      logDebug('ws-onend', `held=${held} restart=${restarting} fin="${sessionFinal}" int="${latestInterim}"`);
      if (finished) return;

      if (sessionFinal) {
        accumulatedFinal = [accumulatedFinal, sessionFinal].filter(Boolean).join(' ').trim();
        sessionFinal = '';
      }

      if (restarting && (held || waitingHindiRetry || autoMode)) {
        spawnRecognition(activeLang);
        return;
      }

      if (held) {
        if (latestInterim) {
          accumulatedFinal = [accumulatedFinal, latestInterim].filter(Boolean).join(' ').trim();
          latestInterim = '';
        }
        logDebug('ws-restart', `ended before release -> restarting ${activeLang}`);
        spawnRecognition(activeLang);
        return;
      }

      const elapsed = Date.now() - pressTime;
      if (!autoMode && elapsed < MIN_HOLD_MS && !waitingHindiRetry) {
        finished = true;
        clearReleaseTimer();
        logDebug('ws-short-hold', `${elapsed}ms < ${MIN_HOLD_MS}ms ignored`);
        return;
      }

      const bestText = [accumulatedFinal, latestInterim].filter(Boolean).join(' ').trim();
      if (bestText) {
        finishSuccess(bestText);
        return;
      }

      if (autoMode) {
        finishTimeout();
        return;
      }

      if (lang === 'mr' && targetLang === 'mr-IN' && !triedHindiFallback) {
        triedHindiFallback = true;
        activeLang = 'hi-IN';
        waitingHindiRetry = true;
        pendingError = null;
        logDebug('mr-fallback', 'empty result -> retry once with hi-IN');
        onNotice?.(MR_FALLBACK_NOTICE);
        spawnRecognition('hi-IN');
        clearReleaseTimer();
        releaseTimer = setTimeout(() => {
          if (finished) return;
          try {
            currentRec?.abort?.();
          } catch {
            // ignore
          }
          const retryText = [accumulatedFinal, sessionFinal, latestInterim].filter(Boolean).join(' ').trim();
          if (retryText) finishSuccess(retryText);
          else if (pendingError) finishError(pendingError);
          else finishSuccess('');
        }, FINAL_WAIT_MS);
        return;
      }

      if (pendingError) {
        finishError(pendingError);
      } else {
        finishSuccess('');
      }
    };

    try {
      logDebug('ws-start', targetLang);
      rec.start();
      armSilenceTimer();
      return true;
    } catch (err) {
      logDebug('ws-start-err', err?.message || 'start failed');
      finishError('audio-capture');
      return false;
    }
  };

  spawnRecognition(activeLang);

  return function stopWebSpeech(cancelOnly = false) {
    if (finished) return;
    held = false;
    if (cancelOnly) {
      finished = true;
      clearReleaseTimer();
      clearSilenceTimer();
      try {
        currentRec?.abort?.();
      } catch {
        // ignore
      }
      return;
    }
    const elapsed = Date.now() - pressTime;
    logDebug('ws-stop', `elapsed=${elapsed}ms`);

    if (!autoMode && elapsed < MIN_HOLD_MS) {
      finished = true;
      clearReleaseTimer();
      clearSilenceTimer();
      try {
        currentRec?.abort?.();
      } catch {
        // ignore
      }
      return;
    }

    try {
      currentRec?.stop?.();
    } catch {
      // ignore if already stopped
    }

    clearReleaseTimer();
    releaseTimer = setTimeout(() => {
      if (finished) return;
      logDebug('ws-timeout', '2s wait elapsed, using best transcript');
      try {
        currentRec?.abort?.();
      } catch {
        // ignore
      }
      const bestText = [accumulatedFinal, sessionFinal, latestInterim].filter(Boolean).join(' ').trim();
      if (bestText) finishSuccess(bestText);
      else if (pendingError) finishError(pendingError);
      else finishSuccess('');
    }, FINAL_WAIT_MS);
  };
}

// ── Path B: MediaRecorder + /api/stt only (no post-release Web Speech) ────────

const AUDIO_CONSTRAINTS = {
  audio: {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    channelCount: 1,
  },
};

async function sendToStt(blob, mimeType, lang, durationMs) {
  const buffer = await blob.arrayBuffer();
  const audio = arrayBufferToBase64(buffer);
  recordSttSeconds(durationMs / 1000);

  const res = await fetch('/api/stt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audio, mimeType, lang, durationMs }),
  });

  recordApiCode('/api/stt', res.status);
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  if (data?.model) {
    setLastSttModel(data.model);
  }

  if (!res.ok) {
    const reason = data?.error || `HTTP ${res.status}`;
    logDebug('stt-fail', `${res.status} (${data?.model || 'unknown'}): ${reason}`);
    throw new Error(reason);
  }

  return typeof data?.transcript === 'string' ? data.transcript : '';
}

function startMediaRecorder(lang, onResult, onError, onStart, options = {}) {
  const { autoMode = false, silenceTimeoutMs = 8000, onTimeout = null } = options;
  setDebugPath(autoMode ? 'sarvam-mediarecorder-auto' : 'sarvam-mediarecorder');
  let active = true;
  let cancelled = false;
  let recorder = null;
  let stream = null;
  let maxTimer = null;
  let silenceMonitorCleanup = null;
  let startTime = Date.now();
  let autoSilenceTriggered = false;
  const chunks = [];

  const cleanupStream = () => {
    if (maxTimer) {
      clearTimeout(maxTimer);
      maxTimer = null;
    }
    if (silenceMonitorCleanup) {
      silenceMonitorCleanup();
      silenceMonitorCleanup = null;
    }
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
  };

  navigator.mediaDevices.getUserMedia(AUDIO_CONSTRAINTS)
    .then((mediaStream) => {
      if (!active || cancelled) {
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
      } catch (err) {
        cleanupStream();
        startSttCooldown();
        logDebug('mr-init-err', err?.message || 'MediaRecorder init failed');
        onError(getErrorMsg('stt-failed', lang));
        return;
      }

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onerror = () => {
        cleanupStream();
        startSttCooldown();
        logDebug('mr-err', 'MediaRecorder error');
        onError(getErrorMsg('stt-failed', lang));
      };

      recorder.onstart = () => {
        logDebug('mr-audiostart', resolvedLogMime(recorder, mimeType));
        if (active && !cancelled && recorder?.state === 'recording') {
          onStart?.();
        }
      };

      recorder.onstop = async () => {
        const elapsed = Date.now() - startTime;
        const resolvedMime = recorder?.mimeType || mimeType || 'audio/webm';
        cleanupStream();

        if (cancelled) return;

        if (autoSilenceTriggered) {
          logDebug('mr-auto-silence', `${silenceTimeoutMs}ms`);
          onTimeout?.();
          return;
        }

        if (elapsed < MIN_HOLD_MS) {
          logDebug('mr-short-hold', `${elapsed}ms < ${MIN_HOLD_MS}ms ignored`);
          return;
        }

        const blob = new Blob(chunks, { type: resolvedMime });
        if (!blob.size) {
          if (autoMode) {
            onTimeout?.();
            return;
          }
          startSttCooldown();
          logDebug('mr-empty-blob', '0 bytes');
          onError(getErrorMsg('stt-failed', lang));
          return;
        }

        try {
          const transcript = await sendToStt(blob, resolvedMime, lang, elapsed);
          logDebug('mr-result', `"${transcript}"`);
          onResult(transcript);
        } catch (err) {
          startSttCooldown();
          logDebug('mr-stt-err', err?.message || 'stt request failed');
          onError(getErrorMsg('stt-failed', lang));
        }
      };

      recorder.start();

      if (autoMode) {
        // Auto-stop after 8s of silence, or 1.2s trailing silence after speech onset.
        let heardSpeech = false;
        let lastSpeechAt = Date.now();
        let intervalId = null;
        let audioCtx = null;

        try {
          const Ctx = window.AudioContext || window.webkitAudioContext;
          if (Ctx) {
            audioCtx = new Ctx();
            const src = audioCtx.createMediaStreamSource(stream);
            const analyser = audioCtx.createAnalyser();
            analyser.fftSize = 512;
            src.connect(analyser);
            const buf = new Uint8Array(analyser.fftSize);

            intervalId = setInterval(() => {
              if (!recorder || recorder.state !== 'recording') return;
              analyser.getByteTimeDomainData(buf);
              let sum = 0;
              for (let i = 0; i < buf.length; i += 1) {
                const v = (buf[i] - 128) / 128;
                sum += v * v;
              }
              const rms = Math.sqrt(sum / buf.length);
              const now = Date.now();
              if (rms > 0.025) {
                heardSpeech = true;
                lastSpeechAt = now;
              } else if (heardSpeech && now - lastSpeechAt >= 1200) {
                recorder.stop();
              } else if (!heardSpeech && now - startTime >= silenceTimeoutMs) {
                autoSilenceTriggered = true;
                recorder.stop();
              }
            }, 120);
          }
        } catch {
          // AudioContext unavailable — fall back to timeout below
        }

        silenceMonitorCleanup = () => {
          if (intervalId) clearInterval(intervalId);
          if (audioCtx) {
            audioCtx.close().catch(() => {});
          }
        };

        maxTimer = setTimeout(() => {
          if (recorder && recorder.state === 'recording') {
            if (!heardSpeech) autoSilenceTriggered = true;
            recorder.stop();
          }
        }, Math.min(silenceTimeoutMs, MAX_SARVAM_HOLD_MS));
      } else {
        maxTimer = setTimeout(() => {
          if (recorder && recorder.state === 'recording') {
            logDebug('mr-10s-cap', 'max 10s reached');
            recorder.stop();
          }
        }, MAX_SARVAM_HOLD_MS);
      }
    })
    .catch((err) => {
      cleanupStream();
      if (!active || cancelled) return;
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        logDebug('mr-perm-denied', err?.name);
        onError(getErrorMsg('not-allowed', lang));
        return;
      }
      startSttCooldown();
      logDebug('mr-gum-err', err?.name || 'getUserMedia failed');
      onError(getErrorMsg('audio-capture', lang));
    });

  return function stopMediaRecorder(cancelOnly = false) {
    active = false;
    if (cancelOnly) cancelled = true;
    logDebug('mr-stop', `elapsed=${Date.now() - startTime}ms cancel=${cancelOnly}`);
    if (recorder && recorder.state === 'recording') {
      try {
        recorder.stop();
      } catch {
        cleanupStream();
      }
    } else if (cancelOnly || (!autoMode && Date.now() - startTime < MIN_HOLD_MS)) {
      cleanupStream();
    }
  };
}

function resolvedLogMime(recorder, mimeType) {
  return recorder?.mimeType || mimeType || 'default';
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * transcribe(lang, onResult, onError, onInterim, onStart, onNotice, options) → stop()
 * Main hold-to-talk billing mic:
 * - Uses Sarvam MediaRecorder + /api/stt when status.stt is true and not in 5-min cooldown
 * - Uses Web Speech API otherwise (synchronous start inside pointerdown)
 */
export function transcribe(lang, onResult, onError, onInterim, onStart, onNotice, options = {}) {
  const status = getCachedApiStatus();
  const useSarvam = Boolean(status?.stt) && !hasSttCooldown() && checkMediaRecorder();

  if (useSarvam) {
    return startMediaRecorder(lang, onResult, onError, onStart, options);
  }

  return startWebSpeech(lang, onResult, onError, onInterim, onStart, onNotice, options);
}

/**
 * Hands-free single-utterance auto-listen for yes/no & follow-up questions.
 * Cost control: uses Web Speech first; falls back to Sarvam only if Web Speech is unsupported.
 */
export function listenAuto(lang, { onResult, onError, onInterim, onStart, onNotice, onTimeout, timeoutMs = 8000 }) {
  const opts = { autoMode: true, silenceTimeoutMs: timeoutMs, onTimeout };
  if (checkWebSpeech()) {
    return startWebSpeech(lang, onResult, onError, onInterim, onStart, onNotice, opts);
  }
  const status = getCachedApiStatus();
  if (status?.stt && !hasSttCooldown() && checkMediaRecorder()) {
    return startMediaRecorder(lang, onResult, onError, onStart, opts);
  }
  return startWebSpeech(lang, onResult, onError, onInterim, onStart, onNotice, opts);
}
