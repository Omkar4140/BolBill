/**
 * api/tts.js — Vercel serverless wrapper for the TTS handler.
 * Vercel Node.js runtime: export default async function(req, res)
 */
import { ttsHandler } from '../lib/handlers.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method not allowed' });
  }
  const result = await ttsHandler(req.body, process.env);
  if (result.audioBuffer) {
    res.status(200).set('Content-Type', result.contentType).send(result.audioBuffer);
  } else {
    res.status(result.status).json(result.body);
  }
}
