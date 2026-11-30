/* Live microphone capture.
   - Streaming mode: raw 16 kHz mono PCM chunks over WebSocket -> backend -> Saaras v4,
     with partial transcripts while speaking.
   - Fallback mode: one-shot MediaRecorder capture for batch transcription. */

export interface Recording {
  base64: string;
  mimeType: string;
}

export function isVoiceSupported(): boolean {
  return typeof window !== 'undefined'
    && typeof navigator !== 'undefined'
    && !!navigator.mediaDevices
    && typeof navigator.mediaDevices.getUserMedia === 'function';
}

function isStreamingSupported(): boolean {
  return typeof WebSocket !== 'undefined' && typeof (window as { AudioWorklet?: unknown }).AudioWorklet !== undefined;
}

export interface StreamCallbacks {
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string, fatal: boolean) => void;
  onReady?: () => void;
  /** Called when the upstream WebSocket closes (e.g. after server-side VAD end-of-utterance). */
  onClose?: () => void;
}

/** Downmix + resample to 16 kHz mono 16-bit PCM using an AudioWorklet. */
const WORKLET_SRC = `
class PcmResampler extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pos = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (input && input[0]) {
      // Downmix to mono
      let mono;
      if (input.length === 1) {
        mono = input[0];
      } else {
        mono = new Float32Array(input[0].length);
        for (let ch = 0; ch < input.length; ch++) {
          const data = input[ch];
          for (let i = 0; i < data.length; i++) mono[i] += data[i] / input.length;
        }
      }
      this.port.postMessage(mono.slice(0));
    }
    return true;
  }
}
registerProcessor('pcm-resampler', PcmResampler);
`;

export class LiveStreamer {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private ws: WebSocket | null = null;
  private src: MediaStreamAudioSourceNode | null = null;
  private worklet: AudioWorkletNode | null = null;
  private ratio = 1;
  private carry = new Float32Array(0);

  get isActive(): boolean {
    return this.ws !== null;
  }

  async start(wsUrl: string, cb: StreamCallbacks): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new Ctx();
    await this.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'application/javascript' })));
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.worklet = new AudioWorkletNode(this.ctx, 'pcm-resampler');
    this.ratio = this.ctx.sampleRate / 16000;

    this.ws = new WebSocket(wsUrl);
    this.ws.binaryType = 'arraybuffer';

    this.ws.onopen = () => {
      if (this.src && this.worklet) this.src.connect(this.worklet);
      cb.onReady?.();
    };
    this.ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data as string) as { event: string; text?: string; message?: string; isFatal?: boolean };
        if (msg.event === 'ready') cb.onReady?.();
        else if (msg.event === 'transcript.partial' && typeof msg.text === 'string') cb.onPartial(msg.text);
        else if (msg.event === 'transcript.final' && typeof msg.text === 'string') cb.onFinal(msg.text);
        else if (msg.event === 'error') cb.onError(msg.message ?? 'Voice error', !!msg.isFatal);
      } catch { /* ignore non-JSON */ }
    };
    this.ws.onerror = () => cb.onError('Could not connect to the voice service.', true);
    this.ws.onclose = () => { this.ws = null; cb.onClose?.(); };

    this.worklet.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const chunk: Float32Array = e.data;
      // Resample by linear interpolation to 16 kHz.
      const combined = new Float32Array(this.carry.length + chunk.length);
      combined.set(this.carry);
      combined.set(chunk, this.carry.length);
      const outLen = Math.floor(combined.length / this.ratio);
      const out = new Int16Array(outLen);
      for (let i = 0; i < outLen; i++) {
        const idx = i * this.ratio;
        const i0 = Math.floor(idx);
        const frac = idx - i0;
        const s = i0 + 1 < combined.length
          ? combined[i0] * (1 - frac) + combined[i0 + 1] * frac
          : combined[i0];
        out[i] = Math.max(-1, Math.min(1, s)) * 32767;
      }
      const consumed = Math.floor(outLen * this.ratio);
      this.carry = combined.slice(consumed);
      if (out.length > 0) this.ws.send(out.buffer);
    };
  }

  async stop(): Promise<void> {
    try { this.ws?.send(JSON.stringify({ event: 'end' })); } catch { /* ignore */ }
    // Give the final transcript a moment to arrive before tearing down.
    await new Promise((r) => setTimeout(r, 700));
    this.cleanup();
  }

  private cleanup() {
    this.worklet?.port.close();
    this.worklet?.disconnect();
    this.src?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    try { this.ws?.close(); } catch { /* ignore */ }
    this.ctx?.close().catch(() => {});
    this.worklet = null;
    this.src = null;
    this.stream = null;
    this.ws = null;
    this.ctx = null;
    this.carry = new Float32Array(0);
  }
}

/* ---------- one-shot fallback (used when streaming is unavailable) ---------- */

export function isRecorderSupported(): boolean {
  return isVoiceSupported() && typeof MediaRecorder !== 'undefined';
}

export class AudioRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];

  async start(): Promise<void> {
    this.chunks = [];
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
    this.recorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    this.recorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data);
    };
    this.recorder.start();
  }

  stop(): Promise<Recording | null> {
    return new Promise((resolve) => {
      if (!this.recorder || this.recorder.state === 'inactive') {
        this.cleanup();
        resolve(null);
        return;
      }
      const mimeType = this.recorder.mimeType || 'audio/webm';
      this.recorder.onstop = () => {
        const blob = new Blob(this.chunks, { type: mimeType });
        this.cleanup();
        if (blob.size < 800) {
          resolve(null);
          return;
        }
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = reader.result as string;
          resolve({ base64: result.slice(result.indexOf(',') + 1), mimeType });
        };
        reader.readAsDataURL(blob);
      };
      this.recorder.stop();
    });
  }

  private cleanup() {
    this.stream?.getTracks().forEach((tr) => tr.stop());
    this.stream = null;
    this.recorder = null;
  }
}
