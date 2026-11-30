/**
 * handlers.js — pure async handler functions for /api/status, /api/parse, /api/tts and /api/stt.
 * No Express dependency: accepts (body, env) and returns a plain result object.
 * Called by server.js (Express) and api/*.js (Vercel serverless).
 */

// ── Status handler (booleans only, never exposes secrets) ─────────────────────
export function statusHandler(env) {
  const hasSarvam = Boolean(env?.SARVAM_API_KEY);
  const hasGroq = Boolean(env?.GROQ_API_KEY);
  return {
    status: 200,
    body: {
      stt: hasSarvam,
      tts: hasSarvam,
      llm: hasGroq,
    },
  };
}

// ── In-memory cache for parse results ────────────────────────────────────────
const parseCache = new Map();

// ── System prompt (<250 tokens) ───────────────────────────────────────────────
const SYSTEM_PROMPT = `You are a voice-billing parser for an Indian kirana shop.
Given a Hindi, Marathi or Hinglish utterance, return ONLY valid JSON matching this schema — no markdown or explanation:
{
  "intent": "bill|fix|restock|udhaar|payment_received|summary|confirm|cancel|price_update|yes|no|unknown",
  "items": [{"name":"","brand":"","qty":0,"unit":"","price":null,"confidence":0.0}],
  "fix": {"action":"add|remove|set_qty|replace","target":"","replace_with":""},
  "customer": "",
  "amount": null,
  "phone": "",
  "payment_mode": "cash|udhaar|null",
  "confidence": 0.0
}
Set "fix": null unless intent is "fix". Set "amount" for payment_received. If unclear, set intent "unknown" and confidence < 0.5.`;

// ── Groq parse handler ─────────────────────────────────────────────────────────
export async function parseHandler(body, env) {
  if (!env.GROQ_API_KEY) {
    return { status: 503, body: { error: 'key not set' } };
  }

  const text = (body?.text || '').trim();
  if (!text) {
    return { status: 400, body: { error: 'text required' } };
  }

  // Cache hit
  if (parseCache.has(text)) {
    return { status: 200, body: parseCache.get(text) };
  }

  const model = env.GROQ_MODEL || 'llama-3.1-8b-instant';

  let raw;
  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 200,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: text },
        ],
      }),
    });

    if (!response.ok) {
      return { status: 502, body: { error: 'upstream error' } };
    }

    const data = await response.json();
    raw = data?.choices?.[0]?.message?.content ?? '';
  } catch {
    return { status: 502, body: { error: 'upstream error' } };
  }

  // Validate JSON
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { status: 502, body: { error: 'bad response' } };
  }

  parseCache.set(text, parsed);
  return { status: 200, body: parsed };
}

// ── Sarvam TTS handler ─────────────────────────────────────────────────────────
const SARVAM_LANG = {
  hi: 'hi-IN',
  mr: 'mr-IN',
  hinglish: 'hi-IN',
};

const DEFAULT_SARVAM_TTS_MODEL = 'bulbul:v3';
const DEFAULT_SARVAM_STT_MODEL = 'saaras:v4';

function pickTtsSpeaker(model) {
  if (model === 'bulbul:v4-flash') return 'shubh_enhi_ads';
  if (model.startsWith('bulbul:v3')) return 'shubh';
  return undefined;
}

function sanitizeUpstreamReason(status, rawText) {
  let msg = '';
  try {
    const parsed = JSON.parse(rawText);
    msg =
      parsed?.error?.message ||
      parsed?.message ||
      parsed?.detail ||
      parsed?.code ||
      (typeof parsed?.error === 'string' ? parsed.error : '') ||
      '';
  } catch {
    msg = typeof rawText === 'string' ? rawText : '';
  }
  const clean = String(msg).replace(/[\r\n]+/g, ' ').trim().slice(0, 120);
  return clean ? `Sarvam ${status}: ${clean}` : `Sarvam HTTP ${status}`;
}

export async function ttsHandler(body, env) {
  if (!env?.SARVAM_API_KEY) {
    return { status: 503, body: { error: 'key not set' } };
  }

  const text = (body?.text || '').trim();
  const langCode = SARVAM_LANG[body?.lang] || 'hi-IN';

  if (!text) {
    return { status: 400, body: { error: 'text required' } };
  }

  const ttsModel = (env.SARVAM_TTS_MODEL || '').trim() || DEFAULT_SARVAM_TTS_MODEL;
  const speaker = pickTtsSpeaker(ttsModel);
  const payload = {
    text,
    target_language_code: langCode,
    model: ttsModel,
    pace: 1.0,
    speech_sample_rate: 22050,
    enable_preprocessing: true,
  };
  if (speaker) payload.speaker = speaker;

  let data;
  try {
    const response = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': env.SARVAM_API_KEY,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      return {
        status: response.status || 502,
        body: { error: sanitizeUpstreamReason(response.status, errText), model: ttsModel },
      };
    }

    data = await response.json();
  } catch (err) {
    return { status: 502, body: { error: `tts network error: ${err?.message || 'failed'}`, model: ttsModel } };
  }

  const audioBase64 = data?.audios?.[0];
  if (!audioBase64) {
    return { status: 502, body: { error: 'no audio in response', model: ttsModel } };
  }

  // Decode base64 → Buffer
  const audioBuffer = Buffer.from(audioBase64, 'base64');
  return {
    status: 200,
    audioBuffer,
    contentType: 'audio/wav',
  };
}

// ── Sarvam STT handler ─────────────────────────────────────────────────────────
// Sarvam synchronous REST API (/speech-to-text) limits: max 30 seconds, max 10 MB.
const MAX_STT_DURATION_MS = 30000;
const MAX_STT_BYTES = 10 * 1024 * 1024;
const QUOTA_STATUS_CODES = new Set([402, 403, 429]);

const MIME_TO_EXT = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'mp4',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/wav': 'wav',
  'audio/wave': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
};

function isQuotaOrLimitError(status, rawText) {
  if (QUOTA_STATUS_CODES.has(status)) return true;
  return /quota|limit|credit|insufficient|balance|rate/i.test(rawText || '');
}

async function callSarvamStt({ audioBuffer, cleanMime, ext, model, langCode, mode, apiKey }) {
  const formData = new FormData();
  const blob = new Blob([audioBuffer], { type: cleanMime });
  formData.append('file', blob, `audio.${ext}`);
  formData.append('model', model);
  formData.append('language_code', langCode);
  if (model.startsWith('saaras')) {
    formData.append('mode', mode);
  }

  const response = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
    },
    body: formData,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    return { ok: false, status: response.status, rawText: errText };
  }

  const data = await response.json();
  return { ok: true, status: 200, data };
}

export async function sttHandler(body, env) {
  if (!env?.SARVAM_API_KEY) {
    return { status: 503, body: { error: 'key not set' } };
  }

  const audioBase64 = typeof body?.audio === 'string' ? body.audio.trim() : '';
  if (!audioBase64) {
    return { status: 400, body: { error: 'audio required' } };
  }

  if (typeof body?.durationMs === 'number' && body.durationMs > MAX_STT_DURATION_MS) {
    return { status: 400, body: { error: 'audio exceeds 30s limit' } };
  }

  const strippedBase64 = audioBase64.replace(/^data:[^;]+;base64,/, '');
  const audioBuffer = Buffer.from(strippedBase64, 'base64');
  if (!audioBuffer.length) {
    return { status: 400, body: { error: 'empty audio' } };
  }
  if (audioBuffer.length > MAX_STT_BYTES) {
    return { status: 400, body: { error: 'audio exceeds 10MB limit' } };
  }

  const rawMime = typeof body?.mimeType === 'string' ? body.mimeType : 'audio/webm';
  const cleanMime = rawMime.split(';')[0].trim().toLowerCase() || 'audio/webm';
  const ext = MIME_TO_EXT[cleanMime] || 'webm';

  const lang = body?.lang;
  const langCode = SARVAM_LANG[lang] || 'hi-IN';
  const mode = lang === 'hinglish' ? 'codemix' : 'transcribe';

  const primaryModel = (env.SARVAM_STT_MODEL || '').trim() || DEFAULT_SARVAM_STT_MODEL;
  const fallbackModel = (env.SARVAM_STT_MODEL_FALLBACK || '').trim();

  let usedModel = primaryModel;
  let attempt;
  try {
    attempt = await callSarvamStt({
      audioBuffer,
      cleanMime,
      ext,
      model: primaryModel,
      langCode,
      mode,
      apiKey: env.SARVAM_API_KEY,
    });

    if (!attempt.ok && fallbackModel && fallbackModel !== primaryModel && isQuotaOrLimitError(attempt.status, attempt.rawText)) {
      usedModel = fallbackModel;
      attempt = await callSarvamStt({
        audioBuffer,
        cleanMime,
        ext,
        model: fallbackModel,
        langCode,
        mode,
        apiKey: env.SARVAM_API_KEY,
      });
    }
  } catch (err) {
    return {
      status: 502,
      body: { error: `STT network error: ${err?.message || 'failed'}`, status: 502, model: usedModel },
    };
  }

  if (!attempt.ok) {
    return {
      status: attempt.status || 502,
      body: {
        error: sanitizeUpstreamReason(attempt.status, attempt.rawText),
        status: attempt.status,
        model: usedModel,
      },
    };
  }

  const transcript = typeof attempt.data?.transcript === 'string' ? attempt.data.transcript.trim() : '';
  return {
    status: 200,
    body: {
      transcript,
      language_code: attempt.data?.language_code ?? langCode,
      model: usedModel,
    },
  };
}
