# ManaBill

**Just speak, get your bill.** Voice-first billing for Indian shopkeepers.

ManaBill lets small vegetable vendors, fruit sellers and grocery shopkeepers create
customer bills by speaking naturally in Telugu, Hindi or English.

```
"Three kilos of tomatoes at thirty rupees per kilo."
  -> Tomatoes · 3 kg x Rs 30  = Rs 90
```

## Features

- **Voice billing** — big microphone button, Sarvam Saaras v3 speech-to-text,
  deterministic parsing of product / quantity / unit / unit price in Telugu
  (native script and romanized), Hindi and English. Ambiguous speech triggers
  clarification prompts; nothing is ever guessed.
- **Manual billing fallback** — full add / edit / remove item workflow without a
  microphone or Sarvam key.
- **Editable bill preview** with subtotals and grand total, always calculated on
  the backend.
- **Explicit confirmation** — a bill is saved only after the shopkeeper confirms.
- **PDF receipts** generated with PDFKit.
- **Payment management** — paid / unpaid status and cash / UPI / other method.
  UPI payments are *never* auto-verified.
- **Bill history** — search by bill number or date, details view, PDF download.
- **Daily sales summary** — bill count, sales, received and due amounts.
- **Separate purchase list** — voice or manual entry ("Add 15 kilos of tomatoes
  and 10 kilos of potatoes"), with purchased marking and deletion, kept fully
  separate from sales bills.
- **Accounts** — phone + password registration and a one-tap demo mode so anyone
  can try the app without signing up. Every shopkeeper's data is isolated.
- **Three languages** — Telugu (default), Hindi and English, switchable anywhere.

## Tech stack

React + Vite + TypeScript · Tailwind CSS · Express + TypeScript ·
SQLite (Node's built-in `node:sqlite`) · Sarvam Saaras v3 (STT) ·
Sarvam Bulbul v4 Flash (TTS) · PDFKit · Vitest + supertest

## Run locally

```bash
npm install
cp .env.example .env     # optional: add SARVAM_API_KEY
npm run dev              # frontend on :5173, proxying /api to :3000
npm start                # in another tab: backend on :3000
```

## Sarvam AI voice configuration

- **Variable name**: `SARVAM_API_KEY`
- **Where**: backend environment only (never in frontend code — the key is
  read exclusively in `server/sarvam.ts` and `server/stream.ts`)
- **How**: put `SARVAM_API_KEY=your-key` in a `.env` file at the project root
  (see `.env.example`), or export it in your shell / Docker environment
  (`docker compose` reads `.env` automatically)
- **Without a key**: the app starts normally, manual billing works, and voice
  buttons show a "voice is not available" message
- **With an invalid key**: a clear error appears and manual billing stays usable

Models used: **Saaras v4** (speech-to-text, batch REST + realtime WebSocket
streaming with live partial transcripts) and **Bulbul v4 Flash**
(text-to-speech), in Telugu, Hindi and English.

## Run with Docker (recommended)

```bash
cp .env.example .env     # optional: add SARVAM_API_KEY
docker compose up --build
```

The app is served on **http://localhost:3000**. It starts and works fully
(with manual billing) **without** a Sarvam API key; voice recording and spoken
replies activate automatically once the key is present. Bills persist in
SQLite on a named Docker volume, so they survive container restarts.

## Tests

```bash
npm test          # unit tests + full API flow tests (34 tests)
npm run typecheck # frontend typecheck
npm run typecheck:server
```

## Architecture notes

- **Server-authoritative money**: the client never sends totals; the backend
  prices every line item and computes the grand total (integer paise internally).
- **Confirmation gate**: `POST /api/bills` rejects requests without
  `confirmed: true`, so an unconfirmed bill can never be persisted.
- **Duplicate prevention**: bill numbers are sequential per shopkeeper
  (`INV-1`, `INV-2`, …) with a unique index per user.
- **Isolation**: every query is scoped by the session's user id.
- **Secrets**: `SARVAM_API_KEY` is read only on the backend; the browser never
  sees it.
- **Graceful degradation**: `/api/voice/*` returns a clear "voice unavailable"
  response when Sarvam is not configured, and the UI switches to manual entry.

## Project layout

```
server/          Express app, SQLite storage, Sarvam clients, PDF, parser
  parse/         Offline multilingual speech parser (Telugu/Hindi/English)
shared/          Types shared by frontend and backend
src/             React frontend (screens, i18n, API client, audio recorder)
tests/           Vitest unit + API tests
```

## What's next

- Real-time streaming STT for hands-free continuous billing
- Voice-driven clarifications ("What is the price of tomatoes?") answered by TTS
- Customer-facing WhatsApp delivery of PDF receipts
- Inventory tracking driven by sales and purchases
- Regional number formats and voice profiles per shopkeeper
