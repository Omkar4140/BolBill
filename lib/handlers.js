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

const SARVAM_SPEAKER = {
  'hi-IN': 'meera',
  'mr-IN': 'meera',
};

export async function ttsHandler(body, env) {
  if (!env.SARVAM_API_KEY) {
    return { status: 503, body: { error: 'key not set' } };
  }

  const text = (body?.text || '').trim();
  const langCode = SARVAM_LANG[body?.lang] || 'hi-IN';

  if (!text) {
    return { status: 400, body: { error: 'text required' } };
  }

  let data;
  try {
    const response = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': env.SARVAM_API_KEY,
      },
      body: JSON.stringify({
        text,
        language_code: langCode,
        model: 'bulbul:v3',
        speaker: SARVAM_SPEAKER[langCode] ?? 'meera',
        pace: 1.0,
        speech_sample_rate: 22050,
      }),
    });

    if (!response.ok) {
      return { status: 502, body: { error: 'tts upstream error' } };
    }

    data = await response.json();
  } catch {
    return { status: 502, body: { error: 'tts upstream error' } };
  }

  const audioBase64 = data?.audios?.[0];
  if (!audioBase64) {
    return { status: 502, body: { error: 'no audio in response' } };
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

export async function sttHandler(body, env) {
  if (!env.SARVAM_API_KEY) {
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

  const formData = new FormData();
  const blob = new Blob([audioBuffer], { type: cleanMime });
  formData.append('file', blob, `audio.${ext}`);
  formData.append('model', 'saaras:v4');
  formData.append('language_code', langCode);
  formData.append('mode', mode);

  let data;
  try {
    const response = await fetch('https://api.sarvam.ai/speech-to-text', {
      method: 'POST',
      headers: {
        'api-subscription-key': env.SARVAM_API_KEY,
      },
      body: formData,
    });

    if (!response.ok) {
      return { status: 502, body: { error: 'stt upstream error' } };
    }

    data = await response.json();
  } catch {
    return { status: 502, body: { error: 'stt upstream error' } };
  }

  const transcript = typeof data?.transcript === 'string' ? data.transcript.trim() : '';
  return {
    status: 200,
    body: {
      transcript,
      language_code: data?.language_code ?? langCode,
    },
  };
}
