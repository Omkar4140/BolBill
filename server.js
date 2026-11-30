import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { statusHandler, parseHandler, ttsHandler, sttHandler } from './lib/handlers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');

const app = express();
const port = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '6mb' }));
app.use(express.static(distDir));

app.get('/api/status', (_req, res) => {
  const result = statusHandler(process.env);
  res.status(result.status).json(result.body);
});

app.post('/api/parse', async (req, res) => {
  const result = await parseHandler(req.body, process.env);
  res.status(result.status).json(result.body);
});

app.post('/api/tts', async (req, res) => {
  const result = await ttsHandler(req.body, process.env);
  if (result.audioBuffer) {
    res.status(200).set('Content-Type', result.contentType).send(result.audioBuffer);
  } else {
    res.status(result.status).json(result.body);
  }
});

app.post('/api/stt', async (req, res) => {
  const result = await sttHandler(req.body, process.env);
  res.status(result.status).json(result.body);
});

app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'not found' });
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    return res.sendFile(path.join(distDir, 'index.html'));
  }
  return next();
});

app.listen(port, '0.0.0.0', () => {
  console.log(`BolBill server listening on http://0.0.0.0:${port}`);
});
