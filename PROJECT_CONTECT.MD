# BolBill project context (read fully before every task)

## BUILD CONSTRAINTS (highest priority)
- Judges run `docker compose up --build` from a fresh clone with NO API keys and NO .env file. The app must then show its main screen (language selection) at http://localhost:3000, not a default server page.
- docker-compose.yml: ports "3000:3000". Pass optional keys as environment entries like GROQ_API_KEY=${GROQ_API_KEY:-} (empty default). Never use env_file.
- Provide .env.example with placeholders only (GROQ_API_KEY, GROQ_MODEL, SARVAM_API_KEY). .env is git-ignored. Never commit keys.
- Stack: JavaScript only (no TypeScript), Node 20, Vite + React + Tailwind frontend, one Express server (server.js) that serves dist/ and has optional routes POST /api/parse and POST /api/tts. Keep dependencies minimal (fuse.js allowed). Use ES modules.
- The server listens on 0.0.0.0 and PORT (default 3000). package-lock.json is committed. .dockerignore excludes node_modules and .env.
- Without keys, /api routes return 503 {"error":"key not set"} and the app silently falls back to the rule-based parser and browser text-to-speech.
- Core parsing is rule-based and offline. The LLM is a fallback only, because the Groq free tier allows about 8k tokens per day. Normal use must cost zero LLM tokens.
- Data lives in localStorage only. No database, no login.
- All code must be our own, well over 300 lines of real logic. No starter template with small changes.
- Never hardcode API model IDs, endpoints or voice names from memory. Check the official Groq and Sarvam docs.

## LANGUAGE AND SCRIPT RULES
- Chrome Web Speech (hi-IN, mr-IN) returns Devanagari text. Wispr Flow dictation may return Devanagari or Roman. The parser must accept BOTH scripts and Devanagari digits.
- Catalogue names, aliases and misspellings, number words, units and command words (haan, nahi, pakka, hata do, ki jagah, aur, cancel, cash) must exist in Devanagari AND Roman.
- All text passed to speak() is written in Devanagari (Hindi voice for Hindi, Marathi and Hinglish; a Marathi voice only if the browser has one). On-screen Hinglish text may be Roman.

## WORKING RULES
- Make only the changes the current task asks for. Do not refactor unrelated files.
- Run the build or tests yourself before finishing and fix failures.
- Finish with a reply of 10 lines or fewer. Do not print file contents.

## PRODUCT SPEC
Build BolBill, a mobile-first web app prototype (React, Vite, Tailwind, localStorage) for voice billing and stock in busy Indian kirana shops. Voice first, touch second. It must work with no API keys, using a rule-based parser and demo mode.

USERS
Kirana owners aged 35-60 with 100+ sales a day, standing, one-handed, in a noisy shop. They speak Hindi, Marathi or Hinglish (Hindi mixed with English brand and unit words), with Mumbai, Pune, Hindi-belt and Gujarati-influenced accents. Many cannot read English comfortably.
UI: choose language at first launch (Hindi, Marathi, Hinglish); all text and spoken replies in it; buttons at least 64px tall, text at least 20px, high contrast, one main action per screen, large cards, bold rupee amounts, green confirm, red remove.

SCREENS: Language, Billing (home), Restock, Summary, Prices (optional).

VOICE AND AI SETUP
Input is a big hold-to-talk mic (ignore under 0.5s) plus a text box "Boliye ya likhiye" so Wispr Flow dictation can type into it. Both feed transcribe(): Wispr Flow API if a key is set, else Sarvam STT, else Web Speech API (hi-IN or mr-IN). speak() uses Sarvam Bulbul, else browser TTS; with no Marathi voice, show text and speak Hindi. One callLLM() per utterance returns JSON only; without a key, the rule-based parser runs. The LLM only parses; code does matching, prices, totals, stock and number-to-words.

VOICE FLOW
1. Billing. User: "Do kilo atta, ek litre tel, do Parle-G." Screen shows heard text, item cards (picture, name, quantity, price) and a large total. App says: "Do kilo atta, ek litre Fortune tel, do Parle-G. Total ek sau saath rupaye."
2. Fix before confirming. "Nahi, teen kilo" changes the last item's quantity; "Tel hata do" removes; "Parle-G ek aur" adds one; "Atta ki jagah chawal" replaces. Show updated cards and read the new total.
3. Confirm. Green button or "pakka" saves the bill, reduces stock, says "Bill ban gaya." Then ask "Kiske naam?" "Ramesh ke naam pe likho" adds to the udhaar ledger; "cash" saves as cash; a 10-digit number opens a prefilled wa.me link, only after the app asks "Bill bhejne ke liye ijazat hai?" and the customer agrees.
4. Restock. "50 packet Maggi add karo." App: "Maggi, 50 packet add. Abhi stock 62. Sahi hai?" User: "haan".
5. Summary. "Aaj ka hisaab" shows and reads total sales, top 5 items, items with stock below 5, and who owes udhaar and how much.
6. Catalogue: 40 preloaded items with Hindi, Marathi and English names, brands, sizes, misspellings, default price and emoji picture (atta, tel Fortune/Saffola, Parle-G, Maggi, chai patti, sugar, rice, dal). Prices editable by tap or voice ("Aashirvaad atta 250").

WHEN THINGS GO WRONG
- Noise or empty text: say "Aawaaz saaf nahi aayi, phir se boliye." After 2 failures show a large tap grid of items. Always show the heard text.
- Accents and misheard words: fuzzy match (Fuse.js) across Hindi, Marathi, English names and misspellings ("parle ji", "maggie", "aata"). Below 0.7 confidence, show top 3 cards and ask "Parle-G ya Parle Monaco?"
- Ambiguous item: "tel" with several in stock asks "Kaun sa tel?" with cards; remember the choice.
- Mixed languages: handle Hindi, Marathi and English in one sentence. Numbers: ek/do/teen/chaar/paanch/das/pachaas; ek/don/teen/char/paach/daha/pannas; also sau, paav 0.25, aadha 0.5, dedh 1.5, dhai 2.5. Units: kilo, kg, gram, litre, packet, dozen, piece.
- Big numbers: quantity above 20 or amount above Rs 1,000 is read back and needs "haan".
- Unknown item: say "Ye saaman nahi mila. Naam aur bhaav bolein," save after "haan".
- Mic denied or offline: show a clear message in the user's language; tap-grid billing, stock and ledger keep working locally.

LLM JSON
{"intent":"bill|fix|restock|udhaar|summary|confirm|cancel|price_update","items":[{"name":"","brand":"","qty":0,"unit":"","price":null,"confidence":0.0}],"fix":{"action":"add|remove|set_qty|replace","target":"","replace_with":""},"customer":"","phone":"","payment_mode":"cash|udhaar|null"}

DEMO MODE: a button runs these without a mic and must give: "Do kilo atta, ek litre tel, do Parle-G" bills atta 2kg, tel 1L, Parle-G 2; "Don kilo sakhar ani ek dozen anda dya" bills sugar 2kg, eggs 1 dozen; "Teen Maggi aur aadha kilo chai patti" bills Maggi 3, chai patti 0.5kg; "Nahi, teen kilo" sets last quantity 3; "50 packet Maggi add karo" restocks Maggi 50; "Ramesh ke naam pe likho" adds udhaar for Ramesh.

BUILD ORDER: core loop first (speak or type, parse, cards, total, confirm, stock), then fixes, restock, summary, udhaar, prices. Out of scope: login, payments, GST, multi-shop, backend.