/**
 * api/stt.js — Vercel serverless wrapper for the STT handler.
 * Vercel Node.js runtime: export default async function(req, res)
 */
import { sttHandler } from '../lib/handlers.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method not allowed' });
  }
  const result = await sttHandler(req.body, process.env);
  res.status(result.status).json(result.body);
}
