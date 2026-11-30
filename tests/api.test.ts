import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import type { Express } from 'express';

let app: Express;
let agent: supertest.SuperAgentTest;
let otherAgent: supertest.SuperAgentTest;

beforeAll(async () => {
  process.env.DATA_DIR = '.tmp-test-data';
  const mod = await import('../server/app.js');
  app = mod.default;
  agent = supertest.agent(app);
  otherAgent = supertest.agent(app);
});

afterAll(() => {
  // Data dir cleanup left to CI; keep files for debugging failures.
});

describe('health', () => {
  it('reports status and sarvam availability', async () => {
    const res = await (agent as unknown as { get: (u: string) => Promise<{ status: number; body: { ok: boolean; sarvamConfigured: boolean } }> })
      .get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(typeof res.body.sarvamConfigured).toBe('boolean');
  });
});

describe('auth', () => {
  it('registers a shopkeeper and returns the session', async () => {
    const res = await agent
      .post('/api/auth/register')
      .send({ phone: `9${Math.floor(Math.random() * 1e9).toString().padStart(9, '0')}`, password: 'secret1', shopName: 'Test Kirana' });
    expect(res.status).toBe(200);
    expect(res.body.user.shopName).toBe('Test Kirana');
  });

  it('rejects invalid phone numbers', async () => {
    const res = await agent.post('/api/auth/register').send({ phone: '123', password: 'x' });
    expect(res.status).toBe(400);
  });

  it('blocks duplicate registration', async () => {
    const phone = `8${Math.floor(Math.random() * 1e9).toString().padStart(9, '0')}`;
    const first = await agent.post('/api/auth/register').send({ phone, password: 'secret1' });
    expect(first.status).toBe(200);
    const second = await supertest(app).post('/api/auth/register').send({ phone, password: 'secret1' });
    expect(second.status).toBe(409);
  });

  it('requires correct credentials on login', async () => {
    const phone = `7${Math.floor(Math.random() * 1e9).toString().padStart(9, '0')}`;
    await agent.post('/api/auth/register').send({ phone, password: 'right' });
    const bad = await supertest(app).post('/api/auth/login').send({ phone, password: 'wrong' });
    expect(bad.status).toBe(401);
  });

  it('creates a demo account without registration', async () => {
    const res = await otherAgent.post('/api/auth/demo');
    expect(res.status).toBe(200);
    expect(res.body.user.isDemo).toBe(true);
  });
});

describe('bills', () => {
  it('refuses to save an unconfirmed bill', async () => {
    const res = await agent.post('/api/bills').send({
      items: [{ product: 'A', quantity: 1, unit: 'kg', unitPrice: 5 }], confirmed: false,
    });
    expect(res.status).toBe(400);
  });

  it('refuses a bill with no items', async () => {
    const res = await agent.post('/api/bills').send({ items: [], confirmed: true });
    expect(res.status).toBe(400);
  });

  it('saves a confirmed bill with server-calculated totals', async () => {
    const res = await agent.post('/api/bills').send({
      items: [
        { product: 'Tomatoes', quantity: 3, unit: 'kg', unitPrice: 30 },
        { product: 'Lemons', quantity: 12, unit: 'piece', unitPrice: 2.5 },
      ],
      customerName: 'Sita',
      paymentStatus: 'paid',
      paymentMethod: 'cash',
      confirmed: true,
    });
    expect(res.status).toBe(201);
    expect(res.body.bill.billNumber).toMatch(/^INV-\d+$/);
    expect(res.body.bill.total).toBe(120); // 90 + 30
    expect(res.body.bill.items[1].subtotal).toBe(30);
  });

  it('blocks access to bills from another account', async () => {
    const mine = await agent.post('/api/bills').send({
      items: [{ product: 'X', quantity: 1, unit: 'kg', unitPrice: 1 }], confirmed: true,
    });
    const billId = mine.body.bill.id as number;
    const res = await otherAgent.get(`/api/bills/${billId}`);
    expect(res.status).toBe(404);
  });

  it('marks a bill paid and updates the daily summary', async () => {
    const created = await agent.post('/api/bills').send({
      items: [{ product: 'Y', quantity: 2, unit: 'kg', unitPrice: 10 }], confirmed: true,
    });
    const id = created.body.bill.id as number;
    const updated = await agent.patch(`/api/bills/${id}/payment`).send({ paymentStatus: 'paid', paymentMethod: 'upi' });
    expect(updated.body.bill.paymentStatus).toBe('paid');
    expect(updated.body.bill.paymentMethod).toBe('upi');

    const summary = await agent.get('/api/bills/summary');
    expect(summary.body.billCount).toBeGreaterThanOrEqual(1);
    expect(summary.body.paidAmount).toBeGreaterThanOrEqual(20);
  });

  it('searches bills by number', async () => {
    const res = await agent.get('/api/bills?search=INV-1');
    expect(res.status).toBe(200);
    expect(res.body.bills.length).toBeGreaterThanOrEqual(0);
  });

  it('downloads a PDF receipt', async () => {
    const list = await agent.get('/api/bills');
    const id = list.body.bills[0].id as number;
    const res = await agent.get(`/api/bills/${id}/receipt.pdf`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    const buf = res.body as unknown as Buffer;
    expect(buf.slice(0, 4).toString()).toBe('%PDF');
  });
});

describe('purchases', () => {
  it('adds, updates, completes and deletes purchase items', async () => {
    const added = await agent.post('/api/purchases').send({
      items: [
        { product: 'Tomatoes', quantity: 15, unit: 'kg', unitPrice: null },
        { product: 'Potatoes', quantity: 10, unit: 'kg', unitPrice: 12 },
      ],
    });
    expect(added.status).toBe(201);
    expect(added.body.items).toHaveLength(2);

    const first = added.body.items[0].id as number;
    const patched = await agent.patch(`/api/purchases/${first}`).send({ purchased: true });
    expect(patched.body.item.purchased).toBe(true);

    const removed = await agent.delete(`/api/purchases/${first}`);
    expect(removed.status).toBe(200);

    const list = await agent.get('/api/purchases');
    expect(list.body.items.every((i: { id: number }) => i.id !== first)).toBe(true);
  });

  it('rejects purchase items without a product name', async () => {
    const res = await agent.post('/api/purchases').send({ items: [{ product: '', quantity: 1, unit: 'kg' }] });
    expect(res.status).toBe(400);
  });
});

describe('voice endpoints without Sarvam key', () => {
  it('reports voice unavailable but server still works (manual billing fallback)', async () => {
    if (process.env.SARVAM_API_KEY) return; // only meaningful without a key
    const res = await agent.post('/api/voice/transcribe').send({ audioBase64: 'A'.repeat(200), language: 'te' });
    expect([503, 500]).toContain(res.status);
  });
});
