# BolBill

Voice-first billing, stock, and udhaar ledger web app prototype for Indian kirana shops. Works in Hindi, Marathi, and Hinglish, with an offline rule-based parser, localStorage persistence, and optional cloud AI/speech upgrades.

## Demo video

[![BolBill Demo Video](https://img.youtube.com/vi/cvRpTpBNhF8/hqdefault.jpg)](https://youtu.be/cvRpTpBNhF8?si=Zs_xT-rRAarSH-Ha)

[Watch the demo video on YouTube](https://youtu.be/cvRpTpBNhF8?si=Zs_xT-rRAarSH-Ha)

## One-command Docker run

From a fresh clone (no `.env` file or API keys needed):

```bash
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000) to see the Language selection screen. The Express server listens on `0.0.0.0:3000` (mapped `3000:3000` in `docker-compose.yml`).

## Voice recognition note

Without a Sarvam key (`SARVAM_API_KEY`), voice input runs on the browser's **Web Speech API** (supported on Chrome and Edge; `hi-IN` and `mr-IN`) and spoken replies use the browser's `speechSynthesis` (falling back to Hindi + on-screen Devanagari text if no Marathi voice is installed). On unsupported browsers, the mic button is hidden and billing works via the text box and tap grid.

## Demo mode

On the Billing screen, tap the **Demo** button repeatedly to step through 6 built-in utterances without a microphone:
1. `"Do kilo atta, ek litre tel, do Parle-G"` — bills atta 2 kg, tel 1 L, Parle-G 2
2. `"Don kilo sakhar ani ek dozen anda dya"` — bills sugar 2 kg, eggs 1 dozen (Marathi)
3. `"Teen Maggi aur aadha kilo chai patti"` — bills Maggi 3, chai patti 0.5 kg
4. `"Nahi, teen kilo"` — sets last item quantity to 3
5. `"50 packet Maggi add karo"` — restocks Maggi by 50
6. `"Ramesh ke naam pe likho"` — records udhaar for Ramesh

## Using Wispr Flow dictation

Focus the **"Boliye ya likhiye"** input box on the Billing screen and dictate directly into it using Wispr Flow (Devanagari, Roman, or mixed), then press **Enter** / **→** to run the exact same parsing and billing pipeline.

## Debugging on a phone (`?debug=1`)

Open the app with `?debug=1` in the URL (for example `http://localhost:3000/?debug=1`) to display an on-screen debug panel logging `/api/status` booleans, the chosen voice capture path, speech events, errors, and API HTTP status codes without needing desktop DevTools.

## Shareable receipt links & WhatsApp note

Receipt links (`/#/r/<payload>`) store the bill data directly inside the URL hash using base64url encoding (no database is used, so anyone with the link can view that receipt). Sending real PDF attachments and automated promotions directly inside WhatsApp requires the WhatsApp Business Platform API, which is planned as a future step.

## Enabling optional API keys

All optional keys have empty defaults; missing keys return `503 {"error":"key not set"}` and fall back gracefully. See `.env.example` for the variable names:

- `GROQ_API_KEY` — enables Groq LLM fallback (`POST /api/parse`) only when rule-based confidence is below `0.7` (capped at 15 calls/day client-side, cached in memory)
- `GROQ_MODEL` — optional override for the Groq model (defaults to `llama-3.1-8b-instant`)
- `SARVAM_API_KEY` — enables Sarvam speech-to-text (`POST /api/stt`, Saaras v4) and text-to-speech (`POST /api/tts`, Bulbul v3)

Pass them in your shell before running Docker Compose:

```bash
GROQ_API_KEY=your_key SARVAM_API_KEY=your_key docker compose up --build
```

## Local development & tests

```bash
npm ci
npm test
npm run build
npm start
```
