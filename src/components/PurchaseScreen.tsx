import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Plus, Trash2, CheckCircle2, Loader2, AlertTriangle, Keyboard, ShoppingCart } from 'lucide-react';
import type { ParsedItem, PurchaseItem } from '../../shared/types';
import { api } from '../lib/api';
import { AudioRecorder, isVoiceSupported } from '../lib/audio';
import { useLang } from '../i18n/LanguageContext';
import { UNIT_LABELS, UNIT_VALUES } from '../i18n/strings';

type Phase = 'idle' | 'recording' | 'transcribing' | 'parsing';

interface Draft {
  key: string;
  product: string;
  quantity: number;
  unit: string;
}

export function PurchaseScreen() {
  const { t, lang } = useLang();
  const [items, setItems] = useState<PurchaseItem[] | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [transcript, setTranscript] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const recorderRef = useRef<AudioRecorder | null>(null);
  const isVoice = isVoiceSupported();

  const load = async () => {
    try {
      setItems(await api.listPurchases());
    } catch {
      setError(t('networkError'));
      setItems([]);
    }
  };

  useEffect(() => { load(); }, []);

  const startRecording = async () => {
    setError(null);
    try {
      const rec = new AudioRecorder();
      await rec.start();
      recorderRef.current = rec;
      setPhase('recording');
    } catch {
      setError(t('micPermission'));
    }
  };

  const stopRecording = async () => {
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
      const drafts = parsed.items
        .filter((it: ParsedItem) => it.product || it.quantity)
        .map((it: ParsedItem, i: number) => ({
          key: `${Date.now()}-${i}`,
          product: it.product || '',
          quantity: it.quantity ?? 0,
          unit: it.unit ?? 'kg',
        }));
      if (drafts.length === 0) setError(t('voiceUnavailable'));
      setDrafts((d) => [...d, ...drafts]);
      setPhase('idle');
    } catch (err) {
      const code = (err as { code?: string }).code;
      setError(code === 'SARVAM_MISSING' || code === 'SARVAM_DOWN' ? t('voiceUnavailable') : t('networkError'));
      setPhase('idle');
    }
  };

  const updateDraft = (key: string, patch: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const saveDrafts = async () => {
    setError(null);
    setBusy(true);
    try {
      await api.addPurchases(drafts.map((d) => ({
        product: d.product,
        quantity: d.quantity,
        unit: d.unit,
        unitPrice: null,
      })));
      setDrafts([]);
      setTranscript(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('networkError'));
    } finally {
      setBusy(false);
    }
  };

  const togglePurchased = async (item: PurchaseItem) => {
    await api.updatePurchase(item.id, { purchased: !item.purchased });
    load();
  };

  const removeItem = async (id: number) => {
    await api.deletePurchase(id);
    load();
  };

  const rupee = (v: number) => `₹${v.toFixed(2)}`;

  return (
    <div className="p-4 max-w-lg mx-auto pb-28">
      <div className="bg-white rounded-3xl shadow-lg p-6">
        <div className="flex items-center justify-center gap-2 text-emerald-800">
          <ShoppingCart className="h-6 w-6" />
          <h2 className="text-xl font-bold">{t('purchaseTitle')}</h2>
        </div>
        <p className="mt-1 text-center text-gray-500 text-sm">{t('purchaseHint')}</p>

        <div className="my-6 flex flex-col items-center">
          <button
            type="button"
            disabled={!isVoice || (phase !== 'idle' && phase !== 'recording')}
            onClick={phase === 'idle' ? startRecording : stopRecording}
            aria-label={phase === 'idle' ? t('tapToSpeak') : t('stopAndProcess')}
            className={`relative h-28 w-28 rounded-full flex items-center justify-center text-white shadow-xl transition-transform focus:outline-none focus:ring-4 focus:ring-emerald-300 ${
              phase === 'idle' ? 'bg-emerald-600 hover:bg-emerald-700 active:scale-95' : 'bg-red-600 hover:bg-red-700'
            } ${phase === 'parsing' ? 'opacity-60' : ''}`}
          >
            {phase === 'recording' && <span className="absolute inset-0 rounded-full bg-red-500 animate-ping opacity-30" />}
            {phase === 'parsing' || phase === 'transcribing'
              ? <Loader2 className="h-10 w-10 animate-spin" />
              : phase === 'idle'
                ? <Mic className="h-10 w-10" />
                : <Square className="h-9 w-9" />}
          </button>
          <p className="mt-3 font-medium text-gray-700">
            {phase === 'idle' && t('tapToSpeak')}
            {phase === 'recording' && t('listening')}
            {(phase === 'transcribing' || phase === 'parsing') && t('processing')}
          </p>
        </div>

        {transcript && (
          <div className="mb-4 rounded-xl bg-gray-50 border border-gray-200 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t('transcript')}</p>
            <p className="mt-1 text-gray-800">{transcript}</p>
          </div>
        )}

        {error && (
          <p className="mb-4 text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> {error}
          </p>
        )}

        {drafts.length > 0 && (
          <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3">
            <p className="text-sm font-semibold text-emerald-800 mb-2">{t('addManually')}</p>
            {drafts.map((d) => (
              <div key={d.key} className="mb-2 grid grid-cols-[1fr_70px_80px] gap-2">
                <input
                  type="text"
                  value={d.product}
                  onChange={(e) => updateDraft(d.key, { product: e.target.value })}
                  placeholder={t('product')}
                  className="rounded-lg border border-gray-300 px-3 py-2 text-base"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={d.quantity || ''}
                  onChange={(e) => updateDraft(d.key, { quantity: parseFloat(e.target.value) || 0 })}
                  placeholder={t('quantity')}
                  className="rounded-lg border border-gray-300 px-3 py-2 text-base"
                />
                <select
                  value={d.unit}
                  onChange={(e) => updateDraft(d.key, { unit: e.target.value })}
                  className="rounded-lg border border-gray-300 px-2 py-2 text-base bg-white"
                >
                  {UNIT_VALUES.map((u) => <option key={u} value={u}>{UNIT_LABELS[u]?.[lang] ?? u}</option>)}
                </select>
              </div>
            ))}
            <button
              type="button"
              onClick={saveDrafts}
              disabled={busy}
              className="mt-1 w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white hover:bg-emerald-700 transition disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />}
              {t('addPurchase')}
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setDrafts((ds) => [...ds, { key: `${Date.now()}-m`, product: '', quantity: 0, unit: 'kg' }])}
          className="w-full flex items-center justify-center gap-2 rounded-xl border-2 border-gray-300 px-4 py-3 font-semibold text-gray-700 hover:bg-gray-50 transition"
        >
          <Keyboard className="h-5 w-5" /> {t('addManually')}
        </button>
      </div>

      {/* saved list */}
      <div className="mt-4 space-y-2">
        {items === null && <p className="text-center text-gray-500 py-6">{t('processing')}</p>}
        {items !== null && items.length === 0 && (
          <p className="text-center text-gray-500 py-6">{t('noPurchases')}</p>
        )}
        {items?.map((item) => (
          <div key={item.id} className={`flex items-center gap-3 rounded-2xl shadow p-3 ${item.purchased ? 'bg-emerald-50' : 'bg-white'}`}>
            <button
              type="button"
              onClick={() => togglePurchased(item)}
              aria-label={t('markPurchased')}
              className={`rounded-full p-2 transition ${item.purchased ? 'text-emerald-600' : 'text-gray-300 hover:text-emerald-400'}`}
            >
              <CheckCircle2 className="h-7 w-7" />
            </button>
            <div className="flex-1 min-w-0">
              <p className={`font-semibold text-gray-900 truncate ${item.purchased ? 'line-through text-gray-500' : ''}`}>
                {item.product}
              </p>
              <p className="text-xs text-gray-500">
                {item.quantity} {item.unit}
                {item.unitPrice !== null ? ` · ${rupee(item.unitPrice)}/${item.unit}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => removeItem(item.id)}
              aria-label={t('delete')}
              className="rounded-lg p-2 text-red-500 hover:bg-red-50 transition"
            >
              <Trash2 className="h-5 w-5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
