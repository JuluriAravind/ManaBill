/* Sarvam AI integration. SARVAM_API_KEY lives only on the backend.
   All helpers throw a typed SarvamUnavailableError (so callers can fall back
   to manual billing) when Sarvam is not configured or fails. */

const SARVAM_BASE = 'https://api.sarvam.ai';

export class SarvamUnavailableError extends Error {
  status: number;
  constructor(message: string, status = 503) {
    super(message);
    this.name = 'SarvamUnavailableError';
    this.status = status;
  }
}

function apiKey(): string | null {
  const key = process.env.SARVAM_API_KEY?.trim();
  return key ? key : null;
}

export function isSarvamConfigured(): boolean {
  return apiKey() !== null;
}

function headers(): Record<string, string> {
  return { 'api-subscription-key': apiKey() ?? '' };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retry helper: retries 429/5xx/network errors with backoff, up to 3 tries. */
async function withRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const status = err instanceof SarvamUnavailableError ? err.status : 0;
      const retryable = status === 429 || status >= 500 || status === 0;
      if (!retryable || attempt === retries) break;
      await sleep(500 * 2 ** attempt);
    }
  }
  throw lastErr;
}

async function readError(res: Response): Promise<string> {
  try {
    const data = await res.json() as { error?: { message?: string }; detail?: string };
    return data.error?.message ?? data.detail ?? `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

/** Saaras v4 speech-to-text (REST, ≤30s clips). Returns transcript + language. */
export async function speechToText(
  audio: Buffer,
  filename = 'speech.webm',
  languageCode = 'unknown',
): Promise<{ transcript: string; languageCode: string }> {
  const key = apiKey();
  if (!key) throw new SarvamUnavailableError('Sarvam API key not configured.', 503);

  return withRetry(async () => {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(audio)]), filename);
    form.append('model', 'saaras:v4');
    form.append('mode', 'transcribe');
    if (languageCode && languageCode !== 'unknown') {
      form.append('language_code', languageCode);
    }
    const res = await fetch(`${SARVAM_BASE}/speech-to-text`, {
      method: 'POST',
      headers: headers(),
      body: form,
    });
    if (!res.ok) {
      throw new SarvamUnavailableError(`Sarvam STT failed: ${await readError(res)}`, res.status);
    }
    const data = await res.json() as { transcript?: string; language_code?: string };
    return {
      transcript: data.transcript ?? '',
      languageCode: data.language_code ?? languageCode,
    };
  });
}

/** Bulbul v4 Flash text-to-speech. Returns WAV audio bytes. */
export async function textToSpeech(
  text: string,
  languageCode = 'te-IN',
): Promise<{ audio: Buffer; mimeType: string }> {
  const key = apiKey();
  if (!key) throw new SarvamUnavailableError('Sarvam API key not configured.', 503);

  return withRetry(async () => {
    const res = await fetch(`${SARVAM_BASE}/text-to-speech`, {
      method: 'POST',
      headers: { ...headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: text.slice(0, 2500),
        language_code: languageCode,
        model: 'bulbul:v4-flash',
        speaker: 'shubh_enhi_ads',
        speech_sample_rate: 24000,
      }),
    });
    if (!res.ok) {
      throw new SarvamUnavailableError(`Sarvam TTS failed: ${await readError(res)}`, res.status);
    }
    const data = await res.json() as { audios?: string[] };
    const b64 = data.audios?.[0];
    if (!b64) throw new SarvamUnavailableError('Sarvam TTS returned no audio.', 502);
    return { audio: Buffer.from(b64, 'base64'), mimeType: 'audio/wav' };
  });
}
