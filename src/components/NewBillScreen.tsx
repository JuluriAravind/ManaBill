import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic, Square, Plus, Trash2, CheckCircle2, Loader2, AlertTriangle,
  FileText, Download, Keyboard, Volume2,
} from 'lucide-react';
import type { Bill, BillItemInput, MissingField, ParsedItem } from '../../shared/types';
import { api } from '../lib/api';
import { AudioRecorder, LiveStreamer, isVoiceSupported, isRecorderSupported } from '../lib/audio';
import { useLang } from '../i18n/LanguageContext';
import { UNIT_LABELS, UNIT_VALUES } from '../i18n/strings';

type Phase = 'idle' | 'recording' | 'transcribing' | 'parsing' | 'confirming' | 'saving' | 'saved';
type PaymentStatus = 'paid' | 'unpaid';
type PaymentMethod = 'cash' | 'upi' | 'other';

interface Row extends BillItemInput {
  key: string;
}

export function NewBillScreen() {
  const { t, lang } = useLang();
  const [phase, setPhase] = useState<Phase>('idle');
  const [transcript, setTranscript] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [missing, setMissing] = useState<MissingField[]>([]);
  const [clarifyHint, setClarifyHint] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('unpaid');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [error, setError] = useState<string | null>(null);
  const [savedBill, setSavedBill] = useState<Bill | null>(null);
  const [manualMode, setManualMode] = useState(false);
  const [partial, setPartial] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const recorderRef = useRef<AudioRecorder | null>(null);
  const streamerRef = useRef<LiveStreamer | null>(null);
  const finalsRef = useRef<string[]>([]);

  const total = rows.reduce((sum, r) => sum + (r.quantity || 0) * (r.unitPrice || 0), 0);
  const isVoice = isVoiceSupported();

  const applyParsed = useCallback((items: ParsedItem[]) => {
    if (items.length === 0) {
      setClarifyHint(t('voiceUnavailable'));
      setManualMode(true);
      return;
    }
    const newRows: Row[] = items.map((it, i) => ({
      key: `${Date.now()}-${i}`,
      product: it.product || '',
      quantity: it.quantity ?? 0,
      unit: it.unit ?? 'kg',
      unitPrice: it.unitPrice ?? 0,
    }));
    const allMissing = items.flatMap((it) => it.missing);
    setRows(newRows);
    setMissing(allMissing);
    setPhase('confirming');
    if (allMissing.length > 0) {
      setClarifyHint(t('askClarify') + ' ' + allMissing.map((m) => t(`missing${m.charAt(0).toUpperCase()}${m.slice(1)}`)).join(', '));
    } else {
      setClarifyHint(null);
    }
  }, [t]);

  const startRecording = async () => {
    setError(null);
    finalsRef.current = [];
    setPartial(null);
    setTranscript(null);
    if (isRecorderSupported()) {
      try {
        const live = new LiveStreamer();
        await live.start(api.streamUrl(lang), {
          onPartial: (text) => setPartial(text),
          onFinal: (text) => {
            finalsRef.current.push(text);
            setPartial(text);
          },
          onError: (message, fatal) => {
            if (fatal) {
              setError(message);
              void stopLiveToManual();
            } else {
              setError(message);
            }
          },
          // Sarvam closes the WS after VAD detects end-of-utterance. When that
          // happens, auto-stop so the shopkeeper doesn't have to click Stop.
          onClose: () => {
            if (streamerRef.current) void stopRecording();
          },
        });
        streamerRef.current = live;
        setStreaming(true);
        setPhase('recording');
        return;
      } catch {
        // fall through to one-shot recording
      }
    }
    try {
      const rec = new AudioRecorder();
      await rec.start();
      recorderRef.current = rec;
      setStreaming(false);
      setPhase('recording');
    } catch {
      setError(t('micPermission'));
    }
  };

  // Streaming failed mid-way: keep whatever we heard, switch to manual entry.
  const stopLiveToManual = async () => {
    const live = streamerRef.current;
    streamerRef.current = null;
    setStreaming(false);
    if (live) await live.stop();
    const heard = finalsRef.current.join(' ').trim();
    if (heard) setTranscript(heard);
    setPartial(null);
    setPhase('confirming');
    if (!heard) setManualMode(true);
  };

  const stopRecording = async () => {
    if (streaming) {
      const live = streamerRef.current;
      streamerRef.current = null;
      setStreaming(false);
      if (!live) return;
      await live.stop();
      const heard = finalsRef.current.join(' ').trim();
      setPartial(null);
      if (!heard) {
        setError(t('micError'));
        setPhase('idle');
        return;
      }
      setTranscript(heard);
      setPhase('parsing');
      try {
        const parsed = await api.parse(heard);
        applyParsed(parsed.items);
      } catch {
        setError(t('networkError'));
        setManualMode(true);
        setPhase('confirming');
      }
      return;
    }
    const rec = recorderRef.current;
    if (!rec) return;
    setPhase('transcribing');
    const recording = await rec.stop();
    recorderRef.current = null;
    if (!recording) {
      setError(t('micError'));
      setPhase('idle');
      return;
    }
    try {
      const { transcript: text } = await api.transcribe(recording.base64, recording.mimeType, lang);
      setTranscript(text);
      setPhase('parsing');
      const parsed = await api.parse(text);
      applyParsed(parsed.items);
    } catch (err) {
      const code = (err as { code?: string }).code;
      setError(code === 'SARVAM_MISSING' || code === 'SARVAM_DOWN' ? t('voiceUnavailable') : t('networkError'));
      setManualMode(true);
      setPhase('confirming');
      setRows([]);
    }
  };

  const speakText = async (text: string) => {
    try {
      const blob = await api.speak(text, lang);
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
    } catch {
      /* speaking is a nicety; ignore failures */
    }
  };

  const updateRow = (key: string, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const removeRow = (key: string) => setRows((rs) => rs.filter((r) => r.key !== key));

  const addRow = () => {
    setRows((rs) => [...rs, { key: `${Date.now()}-m`, product: '', quantity: 0, unit: 'kg', unitPrice: 0 }]);
    setManualMode(true);
  };

  const confirmBill = async () => {
    setError(null);
    if (rows.length === 0) {
      setError(t('addItem'));
      return;
    }
    setPhase('saving');
    try {
      const bill = await api.createBill({
        items: rows.map((r) => ({ product: r.product, quantity: r.quantity, unit: r.unit, unitPrice: r.unitPrice })),
        customerName: customerName.trim() || null,
        paymentStatus,
        paymentMethod,
        confirmed: true,
      });
      setSavedBill(bill);
      setPhase('saved');
      speakText(t('billSaved'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('networkError'));
      setPhase('confirming');
    }
  };

  const reset = () => {
    setPhase('idle');
    setTranscript(null);
    setRows([]);
    setMissing([]);
    setClarifyHint(null);
    setCustomerName('');
    setPaymentStatus('unpaid');
    setPaymentMethod('cash');
    setError(null);
    setSavedBill(null);
    setManualMode(false);
  };

  useEffect(() => () => {
    recorderRef.current?.stop();
    streamerRef.current?.stop();
  }, []);

  /* ------------------------------ saved view ------------------------------ */
  if (phase === 'saved' && savedBill) {
    return (
      <div className="p-4 max-w-lg mx-auto">
        <div className="bg-white rounded-3xl shadow-lg p-6 text-center">
          <CheckCircle2 className="h-16 w-16 text-emerald-600 mx-auto" />
          <h2 className="mt-3 text-2xl font-bold text-gray-900">{t('billSaved')}</h2>
          <p className="mt-1 text-gray-500">
            {t('billNumber')} {savedBill.billNumber}
          </p>
          <div className="mt-4 text-4xl font-extrabold text-gray-900">₹{savedBill.total.toFixed(2)}</div>
          <div className="mt-6 space-y-2">
            <a
              href={`/api/bills/${savedBill.id}/receipt.pdf`}
              className="flex items-center justify-center gap-2 w-full rounded-xl bg-emerald-600 px-4 py-3.5 font-semibold text-white hover:bg-emerald-700 transition"
            >
              <Download className="h-5 w-5" /> {t('downloadPdf')}
            </a>
            <button
              type="button"
              onClick={reset}
              className="w-full rounded-xl border-2 border-emerald-600 px-4 py-3 font-semibold text-emerald-700 hover:bg-emerald-50 transition"
            >
              {t('newBillAfter')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------------ idle view ------------------------------ */
  if (phase === 'idle' || phase === 'recording' || phase === 'transcribing' || phase === 'parsing') {
    return (
      <div className="p-4 max-w-lg mx-auto">
        <div className="bg-white rounded-3xl shadow-lg p-6">
          <h2 className="text-xl font-bold text-gray-900 text-center">{t('newBill')}</h2>
          <p className="mt-1 text-center text-gray-500 text-sm">{t('example')}</p>

          <div className="my-8 flex flex-col items-center">
            <button
              type="button"
              disabled={!isVoice || (phase !== 'idle' && phase !== 'recording')}
              onClick={phase === 'idle' ? startRecording : stopRecording}
              aria-label={phase === 'idle' ? t('tapToSpeak') : t('stopAndProcess')}
              className={`relative h-36 w-36 rounded-full flex items-center justify-center text-white shadow-xl transition-transform focus:outline-none focus:ring-4 focus:ring-emerald-300 ${
                phase === 'idle' ? 'bg-emerald-600 hover:bg-emerald-700 active:scale-95' : 'bg-red-600 hover:bg-red-700'
              } ${phase === 'transcribing' || phase === 'parsing' ? 'opacity-60' : ''}`}
            >
              {phase === 'recording' && <span className="absolute inset-0 rounded-full bg-red-500 animate-ping opacity-30" />}
              {phase === 'transcribing' || phase === 'parsing'
                ? <Loader2 className="h-14 w-14 animate-spin" />
                : phase === 'idle'
                  ? <Mic className="h-14 w-14" />
                  : <Square className="h-12 w-12" />}
            </button>
            <p className="mt-4 text-lg font-medium text-gray-700">
              {phase === 'idle' && t('tapToSpeak')}
              {phase === 'recording' && t('listening')}
              {phase === 'transcribing' && t('processing')}
              {phase === 'parsing' && t('processing')}
            </p>
            {!isVoice && (
              <p className="mt-2 text-sm text-amber-700 bg-amber-50 rounded-lg px-3 py-2">
                <Keyboard className="inline h-4 w-4 mr-1" />
                {t('addManually')}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => { setManualMode(true); setPhase('confirming'); addRow(); }}
            className="w-full flex items-center justify-center gap-2 rounded-xl border-2 border-gray-300 px-4 py-3 font-semibold text-gray-700 hover:bg-gray-50 transition"
          >
            <Keyboard className="h-5 w-5" />
            {t('addManually')}
          </button>

          {transcript && (
            <div className="mt-4 rounded-xl bg-gray-50 border border-gray-200 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t('transcript')}</p>
              <p className="mt-1 text-gray-800">{transcript}</p>
            </div>
          )}
          {partial && phase === 'recording' && (
            <div className="mt-4 rounded-xl bg-emerald-50 border border-emerald-200 p-3 animate-pulse">
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-600">{t('listening')}</p>
              <p className="mt-1 text-emerald-900">{partial}</p>
            </div>
          )}
          {error && (
            <p className="mt-4 text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> {error}
            </p>
          )}
        </div>
      </div>
    );
  }

  /* --------------------------- confirm/edit view --------------------------- */
  const rupee = (v: number) => `₹${v.toFixed(2)}`;

  return (
    <div className="p-4 max-w-lg mx-auto pb-28">
      {clarifyHint && (
        <div className="mb-4 rounded-2xl bg-amber-50 border border-amber-200 p-4">
          <p className="flex items-start gap-2 text-amber-800 font-medium">
            <AlertTriangle className="h-5 w-5 shrink-0" /> {clarifyHint}
          </p>
          {transcript && (
            <p className="mt-2 text-sm text-amber-700">
              {t('transcript')}: {transcript}
            </p>
          )}
        </div>
      )}

      <div className="bg-white rounded-3xl shadow-lg p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-gray-900">{t('items')}</h2>
          <button
            type="button"
            onClick={addRow}
            className="flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 transition"
          >
            <Plus className="h-4 w-4" /> {t('addItem')}
          </button>
        </div>

        <div className="space-y-3">
          {rows.map((r) => {
            const rowSubtotal = (r.quantity || 0) * (r.unitPrice || 0);
            const rowHasMissing = (r.quantity || 0) <= 0 || (r.unitPrice || 0) <= 0 || !r.product.trim();
            return (
              <div key={r.key} className={`rounded-2xl border p-3 ${rowHasMissing ? 'border-amber-300 bg-amber-50/50' : 'border-gray-200'}`}>
                <div className="flex items-start gap-2">
                  <input
                    type="text"
                    value={r.product}
                    onChange={(e) => updateRow(r.key, { product: e.target.value })}
                    placeholder={t('product')}
                    className="flex-1 rounded-lg border border-gray-300 px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => removeRow(r.key)}
                    aria-label={t('remove')}
                    className="rounded-lg p-2.5 text-red-500 hover:bg-red-50 transition"
                  >
                    <Trash2 className="h-5 w-5" />
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={r.quantity || ''}
                    onChange={(e) => updateRow(r.key, { quantity: parseFloat(e.target.value) || 0 })}
                    placeholder={t('quantity')}
                    className="rounded-lg border border-gray-300 px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <select
                    value={r.unit}
                    onChange={(e) => updateRow(r.key, { unit: e.target.value })}
                    className="rounded-lg border border-gray-300 px-2 py-2.5 text-base bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {UNIT_VALUES.map((u) => <option key={u} value={u}>{UNIT_LABELS[u]?.[lang] ?? u}</option>)}
                  </select>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={r.unitPrice || ''}
                    onChange={(e) => updateRow(r.key, { unitPrice: parseFloat(e.target.value) || 0 })}
                    placeholder={t('price')}
                    className="rounded-lg border border-gray-300 px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <p className="mt-2 text-right text-sm font-semibold text-gray-700">
                  {t('subtotal')}: {rupee(rowSubtotal)}
                </p>
              </div>
            );
          })}
        </div>

        <div className="mt-4 border-t border-gray-200 pt-4">
          <label className="block">
            <span className="text-sm font-medium text-gray-700">{t('customerOptional')}</span>
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </label>
        </div>

        <div className="mt-4">
          <p className="text-sm font-medium text-gray-700 mb-2">{t('paymentStatus')}</p>
          <div className="grid grid-cols-2 gap-2">
            {(['unpaid', 'paid'] as PaymentStatus[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setPaymentStatus(s)}
                className={`rounded-xl py-2.5 font-semibold text-sm transition ${
                  paymentStatus === s
                    ? s === 'paid' ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white'
                    : 'bg-gray-100 text-gray-600'
                }`}
              >
                {t(s)}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3">
          <p className="text-sm font-medium text-gray-700 mb-2">{t('paymentMethod')}</p>
          <div className="grid grid-cols-3 gap-2">
            {(['cash', 'upi', 'other'] as PaymentMethod[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPaymentMethod(m)}
                className={`rounded-xl py-2.5 font-semibold text-sm transition ${
                  paymentMethod === m ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-600'
                }`}
              >
                {t(m)}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between rounded-2xl bg-emerald-50 px-4 py-3">
          <span className="font-semibold text-gray-800">{t('total')}</span>
          <span className="text-3xl font-extrabold text-emerald-800">{rupee(total)}</span>
        </div>

        {error && (
          <p className="mt-4 text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> {error}
          </p>
        )}

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={reset}
            className="flex-1 rounded-xl border-2 border-gray-300 px-4 py-3.5 font-semibold text-gray-700 hover:bg-gray-50 transition"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={confirmBill}
            disabled={phase === 'saving' || rows.length === 0}
            className="flex-[2] flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3.5 font-semibold text-lg text-white hover:bg-emerald-700 active:scale-[.99] transition disabled:opacity-60"
          >
            {phase === 'saving' ? <Loader2 className="h-5 w-5 animate-spin" /> : <FileText className="h-5 w-5" />}
            {phase === 'saving' ? t('saving') : t('confirmBill')}
          </button>
        </div>

        <button
          type="button"
          onClick={() => speakText(`${t('total')}: ${rupee(total)}`)}
          className="mt-3 w-full flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-50 transition"
        >
          <Volume2 className="h-4 w-4" /> {t('amountInWords')}
        </button>
      </div>
    </div>
  );
}
