# Project memory

## Product intent & audience

- **ManaBill**: voice-first billing application for Indian merchants, supporting Telugu, Hindi, and English.
- Core flows: voice-based sales billing, manual billing, purchase list management, bill history/search, daily sales summary, PDF receipts.
- Targeting hackathon submission readiness.
- Demo mode + phone/password login for quick access.

## Brand personality & voice

- Practical, merchant-facing tool; multilingual with Telugu as default language.
- Clarity and accuracy prioritized — clarification prompts when price/quantity missing (never guessed).

## Visual design & UX direction

- Language selector visible across all screens (te/hi/en).
- Listening panel with realtime partial transcripts and a transcript display box.
- Editable bill preview before saving (add/edit/remove items).
- Confirm-before-save gating on bills.
- App served at `localhost:3000`.

## Decisions, constraints & rationale

- **Sarvam AI integration**: Saaras v4 for STT (real-time streaming with partials preferred), Bulbul v4 Flash for TTS.
  - Env var: `SARVAM_API_KEY` — backend only, never exposed to frontend; picked up by Docker Compose from `.env`.
  - Manual billing must fully function without Sarvam credentials; invalid/missing key shows useful error.
  - No hardcoded or simulated transcripts/audio.
- **Data layer**: SQLite file on disk, persistent across restarts.
- **Security**: Account isolation enforced (users cannot read others' bills). Totals calculated backend-side; client never sends totals.
- **Tech stack**: vite-react, Tailwind CSS, Lucide React icons, `@/` path alias → `src/`.
- **Fix applied during audit**: `tsx` moved to production dependencies (container wouldn't boot with it only in devDependencies). Parser fixes for Saaras digit output ("₹30") and quantity misread (3→0.03).
- 34 automated tests passing.

## Open questions & assumptions

- **Docker Compose not executed in sandbox** — Docker not installed; verified equivalent via direct Node run. Needs local `docker compose up --build` confirmation.
- **Not implemented**: WhatsApp bill delivery, inventory sync, streaming TTS (uses single-response TTS).
- Hindi transcription noted as noisier on synthetic source audio.
- `.env.example` should contain variable names only (no real secrets); `.gitignore` must exclude secrets and generated files.