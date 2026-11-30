import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createUser, createDemoUser, findUserByPhone, getUserByToken, createSession,
  destroySession, verifyPassword, createBill, listBills, getBill,
  updateBillPayment, getDailySummary, createPurchaseItem, listPurchaseItems,
  updatePurchaseItem, deletePurchaseItem, DuplicateBillError, db,
} from './db.js';
import { priceItems, ValidationError } from './totals.js';
import { parseSpeech } from './parse/speechParser.js';
import { speechToText, textToSpeech, isSarvamConfigured, SarvamUnavailableError } from './sarvam.js';
import { renderBillPdf } from './pdf.js';
import type { Language, PaymentMethod, PaymentStatus, User } from '../shared/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '15mb' }));
app.use(cookieParser());

const SESSION_COOKIE = 'manabill_session';

function requireUser(req: express.Request, res: express.Response): User | null {
  const token = req.cookies[SESSION_COOKIE];
  const user = getUserByToken(token ?? '');
  if (!user) {
    res.status(401).json({ error: 'Not signed in.' });
    return null;
  }
  return user;
}

const LANG_QUERY: Record<Language, string> = { te: 'te-IN', hi: 'hi-IN', en: 'en-IN' };

function langCode(language: unknown): Language {
  return typeof language === 'string' && ['te', 'hi', 'en'].includes(language) ? (language as Language) : 'te';
}

/* --------------------------- auth + demo --------------------------- */

app.post('/api/auth/register', (req, res) => {
  const { phone, password, shopName } = req.body ?? {};
  if (typeof phone !== 'string' || !/^\d{10}$/.test(phone)) {
    res.status(400).json({ error: 'Enter a 10-digit phone number.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 4) {
    res.status(400).json({ error: 'Password must be at least 4 characters.' });
    return;
  }
  if (findUserByPhone(phone)) {
    res.status(409).json({ error: 'This number is already registered. Please sign in.' });
    return;
  }
  const user = createUser(phone, password, String(shopName ?? '').trim() || 'My Shop');
  const token = createSession(user.id);
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax' });
  res.json({ user });
});

app.post('/api/auth/login', (req, res) => {
  const { phone, password } = req.body ?? {};
  const record = typeof phone === 'string' ? findUserByPhone(phone) : null;
  if (!record || typeof password !== 'string' || !verifyPassword(password, record.passwordHash)) {
    res.status(401).json({ error: 'Wrong phone number or password.' });
    return;
  }
  const token = createSession(record.id);
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax' });
  res.json({ user: { id: record.id, phone: record.phone, shopName: record.shopName, isDemo: record.isDemo } });
});

app.post('/api/auth/demo', (_req, res) => {
  const user = createDemoUser();
  const token = createSession(user.id);
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax' });
  res.json({ user });
});

app.post('/api/auth/logout', (req, res) => {
  const token = req.cookies[SESSION_COOKIE];
  if (token) destroySession(token);
  res.clearCookie(SESSION_COOKIE);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const token = req.cookies[SESSION_COOKIE];
  const user = getUserByToken(token ?? '');
  if (!user) { res.status(401).json({ error: 'Not signed in.' }); return; }
  res.json({ user });
});

/* --------------------------- voice (Sarvam) --------------------------- */

app.post('/api/voice/transcribe', async (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const { audioBase64, mimeType, language } = req.body ?? {};
  if (typeof audioBase64 !== 'string' || audioBase64.length < 100) {
    res.status(400).json({ error: 'No audio received.' });
    return;
  }
  if (!isSarvamConfigured()) {
    res.status(503).json({ error: 'Voice is not configured. Please type the items manually.', code: 'SARVAM_MISSING' });
    return;
  }
  try {
    const audio = Buffer.from(audioBase64, 'base64');
    const lang = langCode(language);
    const { transcript } = await speechToText(audio, mimeType?.includes('wav') ? 'speech.wav' : 'speech.webm', LANG_QUERY[lang]);
    res.json({ transcript });
  } catch (err: unknown) {
    if (err instanceof SarvamUnavailableError) {
      res.status(503).json({ error: 'Voice service is not responding. Please type the items manually.', code: 'SARVAM_DOWN' });
      return;
    }
    res.status(500).json({ error: 'Could not process the audio.' });
  }
});

app.post('/api/voice/parse', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const { transcript } = req.body ?? {};
  if (typeof transcript !== 'string' || !transcript.trim()) {
    res.status(400).json({ error: 'Nothing to parse.' });
    return;
  }
  res.json(parseSpeech(transcript));
});

app.post('/api/voice/speak', async (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const { text, language } = req.body ?? {};
  if (typeof text !== 'string' || !text.trim()) {
    res.status(400).json({ error: 'Nothing to speak.' });
    return;
  }
  if (!isSarvamConfigured()) {
    res.status(503).json({ error: 'Voice is not configured.', code: 'SARVAM_MISSING' });
    return;
  }
  try {
    const lang = langCode(language);
    const { audio, mimeType } = await textToSpeech(text, LANG_QUERY[lang]);
    res.setHeader('Content-Type', mimeType);
    res.send(audio);
  } catch (err: unknown) {
    if (err instanceof SarvamUnavailableError) {
      res.status(503).json({ error: 'Voice service is not responding.', code: 'SARVAM_DOWN' });
      return;
    }
    res.status(500).json({ error: 'Could not generate audio.' });
  }
});

/* ------------------------------- bills ------------------------------- */

app.post('/api/bills', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const { items, customerName, paymentStatus, paymentMethod, confirmed } = req.body ?? {};
  if (confirmed !== true) {
    res.status(400).json({ error: 'Bill must be confirmed by the shopkeeper before saving.' });
    return;
  }
  try {
    const priced = priceItems(items);
    const status: PaymentStatus = paymentStatus === 'paid' ? 'paid' : 'unpaid';
    const method: PaymentMethod = paymentMethod === 'upi' || paymentMethod === 'other' ? paymentMethod : 'cash';
    const bill = createBill(user.id, { ...priced, customerName, paymentStatus: status, paymentMethod: method });
    res.status(201).json({ bill });
  } catch (err) {
    if (err instanceof ValidationError) { res.status(400).json({ error: err.message }); return; }
    if (err instanceof DuplicateBillError) { res.status(409).json({ error: err.message }); return; }
    res.status(500).json({ error: 'Could not save the bill.' });
  }
});

app.get('/api/bills', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const bills = listBills(user.id, {
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    date: typeof req.query.date === 'string' && req.query.date ? req.query.date : undefined,
  });
  res.json({ bills });
});

app.get('/api/bills/summary', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const date = typeof req.query.date === 'string' && req.query.date ? req.query.date : new Date().toISOString().slice(0, 10);
  res.json(getDailySummary(user.id, date));
});

app.get('/api/bills/:id', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const bill = getBill(user.id, Number(req.params.id));
  if (!bill) { res.status(404).json({ error: 'Bill not found.' }); return; }
  res.json({ bill });
});

app.patch('/api/bills/:id/payment', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const { paymentStatus, paymentMethod } = req.body ?? {};
  const status: PaymentStatus = paymentStatus === 'paid' ? 'paid' : 'unpaid';
  const method: PaymentMethod = paymentMethod === 'upi' || paymentMethod === 'other' ? paymentMethod : 'cash';
  const bill = updateBillPayment(user.id, Number(req.params.id), status, method);
  if (!bill) { res.status(404).json({ error: 'Bill not found.' }); return; }
  res.json({ bill });
});

app.get('/api/bills/:id/receipt.pdf', async (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const bill = getBill(user.id, Number(req.params.id));
  if (!bill) { res.status(404).json({ error: 'Bill not found.' }); return; }
  try {
    const pdf = await renderBillPdf(bill, user.shopName ?? 'ManaBill');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="receipt-${bill.billNumber}.pdf"`);
    res.send(pdf);
  } catch {
    res.status(500).json({ error: 'Could not generate the receipt.' });
  }
});

/* --------------------------- purchase list --------------------------- */

app.post('/api/purchases', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const { items } = req.body ?? {};
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Add at least one purchase item.' });
    return;
  }
  const saved = [];
  for (const raw of items) {
    const it = (raw ?? {}) as Record<string, unknown>;
    const product = String(it.product ?? '').trim();
    const quantity = Number(it.quantity);
    const unit = String(it.unit ?? 'piece').trim() || 'piece';
    const unitPrice = it.unitPrice === null || it.unitPrice === undefined || it.unitPrice === ''
      ? null
      : Number(it.unitPrice);
    if (!product) { res.status(400).json({ error: 'Product name is required.' }); return; }
    if (!Number.isFinite(quantity) || quantity <= 0) { res.status(400).json({ error: 'Quantity must be greater than zero.' }); return; }
    if (unitPrice !== null && (!Number.isFinite(unitPrice) || unitPrice < 0)) {
      res.status(400).json({ error: 'Unit price is invalid.' });
      return;
    }
    saved.push(createPurchaseItem(user.id, { product, quantity, unit, unitPrice }));
  }
  res.status(201).json({ items: saved });
});

app.get('/api/purchases', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  res.json({ items: listPurchaseItems(user.id) });
});

app.patch('/api/purchases/:id', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const { product, quantity, unit, unitPrice, purchased } = req.body ?? {};
  const item = updatePurchaseItem(user.id, Number(req.params.id), {
    product: typeof product === 'string' ? product.trim() : undefined,
    quantity: quantity === undefined ? undefined : Number(quantity),
    unit: typeof unit === 'string' ? unit : undefined,
    unitPrice: unitPrice === undefined ? undefined : (unitPrice === null ? null : Number(unitPrice)),
    purchased: typeof purchased === 'boolean' ? purchased : undefined,
  });
  if (!item) { res.status(404).json({ error: 'Purchase item not found.' }); return; }
  res.json({ item });
});

app.delete('/api/purchases/:id', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const ok = deletePurchaseItem(user.id, Number(req.params.id));
  if (!ok) { res.status(404).json({ error: 'Purchase item not found.' }); return; }
  res.json({ ok: true });
});

/* ------------------------------ health ------------------------------ */

app.get('/api/health', (_req, res) => {
  const row = db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number };
  res.json({ ok: true, sarvamConfigured: isSarvamConfigured(), users: Number(row.c) });
});

/* --------------------------- static frontend --------------------------- */

const dist = path.resolve(__dirname, '../dist');
app.use(express.static(dist));
app.get(/^\/(?!api\/).*/, (_req, res) => {
  res.sendFile(path.join(dist, 'index.html'));
});

export default app;
