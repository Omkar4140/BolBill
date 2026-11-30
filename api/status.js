/**
 * api/status.js — Vercel serverless wrapper for GET /api/status.
 * Returns booleans only { stt, tts, llm } — never exposes secrets.
 */
import { statusHandler } from '../lib/handlers.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'method not allowed' });
  }
  const result = statusHandler(process.env);
  res.status(result.status).json(result.body);
}
