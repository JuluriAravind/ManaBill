/* Realtime Saaras v4 streaming proxy.
   Browser  --ws-->  ManaBill backend  --wss-->  Sarvam /speech-to-text-realtime/ws
   The SARVAM_API_KEY never leaves this process. */

import { WebSocketServer, WebSocket } from 'ws';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { isSarvamConfigured } from './sarvam.js';

const SARVAM_WS = 'wss://api.sarvam.ai/speech-to-text-realtime/ws';

const LANG_CODES: Record<string, string> = {
  te: 'te-IN', hi: 'hi-IN', en: 'en-IN',
};

export function attachRealtimeStreaming(server: ReturnType<typeof import('node:http').createServer>): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/api/voice/stream') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (client) => {
      handleSession(client, url.searchParams.get('lang') ?? 'te');
    });
  });
}

function handleSession(client: WebSocket, lang: string): void {
  if (!isSarvamConfigured()) {
    client.send(JSON.stringify({ event: 'error', code: 'SARVAM_MISSING', message: 'Voice is not configured on the server. Please type the items manually.', isFatal: true }));
    client.close();
    return;
  }
  const languageCode = LANG_CODES[lang] ?? 'te-IN';

  let upstream: WebSocket;
  try {
    upstream = new WebSocket(
      `${SARVAM_WS}?language_code=${languageCode}&model=saaras:v4&stream_type=fast&sample_rate=16000&encoding=linear16&endpointing=vad`,
      { headers: { 'api-subscription-key': process.env.SARVAM_API_KEY?.trim() ?? '' } },
    );
  } catch {
    client.send(JSON.stringify({ event: 'error', code: 'SARVAM_DOWN', message: 'Could not reach the voice service.', isFatal: true }));
    client.close();
    return;
  }

  let open = false;
  let closed = false;

  const safeSend = (data: string) => {
    if (!closed && client.readyState === WebSocket.OPEN) client.send(data);
  };
  const closeBoth = () => {
    if (!closed) {
      closed = true;
      try { client.close(); } catch { /* already closed */ }
      try { upstream.close(); } catch { /* already closed */ }
    }
  };

  upstream.on('open', () => {
    open = true;
    safeSend(JSON.stringify({ event: 'ready' }));
  });

  upstream.on('message', (data: Buffer) => {
    // Forward partials / finals / VAD events straight to the browser.
    safeSend(data.toString());
  });

  upstream.on('error', (err) => {
    safeSend(JSON.stringify({ event: 'error', code: 'SARVAM_DOWN', message: `Voice service error: ${err.message}`, isFatal: true }));
    closeBoth();
  });

  upstream.on('close', (code, reason) => {
    if (!open) {
      // Handshake rejected (bad key etc.)
      safeSend(JSON.stringify({ event: 'error', code: `SARVAM_CLOSE_${code}`, message: `Voice service closed before connecting (${reason.toString() || code}). Check the API key on the backend.`, isFatal: true }));
    }
    closeBoth();
  });

  client.on('message', (data: Buffer, isBinary: boolean) => {
    if (!open || upstream.readyState !== WebSocket.OPEN) return;
    if (isBinary) {
      // Raw 16 kHz mono 16-bit PCM from the browser -> base64 audio_input frame.
      upstream.send(JSON.stringify({
        event: 'audio_input',
        audio: data.toString('base64'),
      }));
    } else {
      // Control messages from the browser (flush / end).
      try {
        const msg = JSON.parse(data.toString()) as { event: string };
        if (msg.event === 'flush') upstream.send(JSON.stringify({ event: 'flush' }));
        if (msg.event === 'end') upstream.send(JSON.stringify({ event: 'end' }));
      } catch { /* ignore malformed control frames */ }
    }
  });

  client.on('close', closeBoth);
}
