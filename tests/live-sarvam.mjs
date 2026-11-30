/* Live integration test: streams real TTS-generated audio through the
   ManaBill WebSocket proxy and checks Saaras v4 returns finals. */
import WebSocket from 'ws';

const BASE = 'http://localhost:3000';

async function tts(text, lang, cookie) {
  const res = await fetch(`${BASE}/api/voice/speak`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify({ text, language: lang }),
  });
  if (!res.ok) throw new Error(`TTS ${res.status}: ${await res.text()}`);
  return Buffer.from(await res.arrayBuffer());
}

function wavToPcm(buf) {
  // Strip the 44-byte canonical WAV header -> raw 16-bit PCM.
  return buf.subarray(44);
}

function streamOnce(pcm, lang) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${BASE.replace('http', 'ws')}/api/voice/stream?lang=${lang}`);
    const events = [];
    const timeout = setTimeout(() => { try { ws.close(); } catch {} resolve(events); }, 25000);
    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        events.push(msg);
        if (msg.event === 'transcript.final') {
          clearTimeout(timeout);
          try { ws.close(); } catch {}
          resolve(events);
        }
        if (msg.event === 'error' && msg.isFatal) {
          clearTimeout(timeout);
          try { ws.close(); } catch {}
          resolve(events);
        }
      } catch { /* ignore */ }
    });
    ws.on('error', (e) => { clearTimeout(timeout); reject(e); });
    ws.on('open', () => {
      // Stream in ~100ms frames (3200 bytes = 1600 samples at 16 kHz 16-bit)
      const chunk = 3200;
      let off = 0;
      const iv = setInterval(() => {
        if (off >= pcm.length) {
          clearInterval(iv);
          ws.send(JSON.stringify({ event: 'end' }));
          return;
        }
        ws.send(pcm.subarray(off, off + chunk));
        off += chunk;
      }, 100);
    });
  });
}

async function main() {
  // auth
  const reg = await fetch(`${BASE}/api/auth/demo`, { method: 'POST' });
  const cookie = reg.headers.get('set-cookie')?.split(';')[0] ?? '';

  const cases = [
    { lang: 'en', speak: 'Three kilos of tomatoes at thirty rupees per kilo' },
    { lang: 'te', speak: 'మూడు కిలోల టమాటాలు కిలో ముప్పై రూపాయలు' },
    { lang: 'hi', speak: 'तीन किलो टमाटर, किलो तीस रुपये' },
  ];
  for (const c of cases) {
    try {
      const wav = await tts(c.speak, c.lang, cookie);
      const events = await streamOnce(wavToPcm(wav), c.lang);
      const final = events.find((e) => e.event === 'transcript.final');
      const partials = events.filter((e) => e.event === 'transcript.partial');
      const err = events.find((e) => e.event === 'error');
      console.log(`[${c.lang}] partials=${partials.length} final=${final?.text ?? 'NONE'} error=${err?.message ?? '-'}\n  expected-ish: "${c.speak}"`);
      // also test batch REST path with the same audio
      const b64 = wav.toString('base64');
      const tr = await fetch(`${BASE}/api/voice/transcribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify({ audioBase64: b64, mimeType: 'audio/wav', language: c.lang }),
      });
      const trd = await tr.json();
      console.log(`[${c.lang}] batch REST: ${tr.status} "${trd.transcript ?? trd.error}"`);
    } catch (e) {
      console.log(`[${c.lang}] FAILED: ${e.message}`);
    }
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
