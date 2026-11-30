/**
 * api/parse.js — Vercel serverless wrapper for the parse handler.
 * Vercel Node.js runtime: export default async function(req, res)
 */
import { parseHandler } from '../lib/handlers.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method not allowed' });
  }
  const result = await parseHandler(req.body, process.env);
  res.status(result.status).json(result.body);
}
