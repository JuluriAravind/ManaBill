import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import type {
  Bill, BillItem, DailySummary, PaymentMethod, PaymentStatus, PurchaseItem, User,
} from '../shared/types.js';

const DATA_DIR = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'manabill.db'));

db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  shop_name TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bill_number TEXT NOT NULL,
  customer_name TEXT,
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  payment_method TEXT NOT NULL DEFAULT 'cash',
  total_paise INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, bill_number)
);
CREATE TABLE IF NOT EXISTS bill_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  product TEXT NOT NULL,
  quantity TEXT NOT NULL,
  unit TEXT NOT NULL,
  unit_price_paise INTEGER NOT NULL,
  subtotal_paise INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product TEXT NOT NULL,
  quantity TEXT NOT NULL,
  unit TEXT NOT NULL,
  unit_price_paise INTEGER,
  purchased INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bills_user_date ON bills(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_bill_items_bill ON bill_items(bill_id);
CREATE INDEX IF NOT EXISTS idx_purchases_user ON purchase_items(user_id, purchased);
`);

// Money is stored as integer paise to avoid floating point errors.
export const toPaise = (rupees: number): number => Math.round(rupees * 100);
export const toRupees = (paise: number): number => Math.round(paise) / 100;

/* ------------------------- password + session ------------------------- */

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64).toString('hex');
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(candidate, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createSession(userId: number): string {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, userId);
  return token;
}

export function destroySession(token: string): void {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function getUserByToken(token: string): User | null {
  if (!token) return null;
  const row = db.prepare(`
    SELECT u.id, u.phone, u.shop_name, u.is_demo FROM users u
    JOIN sessions s ON s.user_id = u.id WHERE s.token = ?
  `).get(token) as { id: number; phone: string; shop_name: string; is_demo: number } | undefined;
  if (!row) return null;
  return { id: row.id, phone: row.phone, shopName: row.shop_name, isDemo: !!row.is_demo };
}

/* ------------------------------- users ------------------------------- */

export function createUser(phone: string, password: string, shopName: string): User {
  const hash = hashPassword(password);
  const info = db.prepare(
    'INSERT INTO users (phone, password_hash, shop_name) VALUES (?, ?, ?)'
  ).run(phone, hash, shopName);
  return { id: Number(info.lastInsertRowid), phone, shopName, isDemo: false };
}

export function createDemoUser(): User {
  const phone = `demo-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const info = db.prepare(
    "INSERT INTO users (phone, password_hash, shop_name, is_demo) VALUES (?, '', ?, 1)"
  ).run(phone, 'Demo Shop');
  return { id: Number(info.lastInsertRowid), phone, shopName: 'Demo Shop', isDemo: true };
}

export function findUserByPhone(phone: string): (User & { passwordHash: string }) | null {
  const row = db.prepare('SELECT id, phone, shop_name, is_demo, password_hash FROM users WHERE phone = ?')
    .get(phone) as { id: number; phone: string; shop_name: string; is_demo: number; password_hash: string } | undefined;
  if (!row) return null;
  return {
    id: row.id, phone: row.phone, shopName: row.shop_name, isDemo: !!row.is_demo,
    passwordHash: row.password_hash,
  };
}

/* ------------------------------- bills ------------------------------- */

function rowToBill(row: Record<string, unknown>): Bill {
  const itemRows = db.prepare(
    'SELECT id, product, quantity, unit, unit_price_paise, subtotal_paise FROM bill_items WHERE bill_id = ? ORDER BY id'
  ).all(Number(row.id)) as { id: number; product: string; quantity: string; unit: string; unit_price_paise: number; subtotal_paise: number }[];
  const items: BillItem[] = itemRows.map((ir) => ({
    id: ir.id,
    product: ir.product,
    quantity: Number(ir.quantity),
    unit: ir.unit,
    unitPrice: toRupees(ir.unit_price_paise),
    subtotal: toRupees(ir.subtotal_paise),
  }));
  return {
    id: Number(row.id),
    billNumber: String(row.bill_number),
    customerName: (row.customer_name as string) ?? null,
    paymentStatus: row.payment_status as PaymentStatus,
    paymentMethod: row.payment_method as PaymentMethod,
    total: toRupees(Number(row.total_paise)),
    createdAt: `${String(row.created_at).replace(' ', 'T')}Z`,
    items,
  };
}

export class DuplicateBillError extends Error {
  constructor(message = 'A bill with this number already exists.') {
    super(message);
    this.name = 'DuplicateBillError';
  }
}

export function createBill(
  userId: number,
  input: {
    items: { product: string; quantity: number; unit: string; unitPrice: number; subtotal: number }[];
    total: number;
    customerName?: string | null;
    paymentStatus?: PaymentStatus;
    paymentMethod?: PaymentMethod;
  }
): Bill {
  // Bill numbers are per-shopkeeper and sequential: INV-1, INV-2 ...
  const maxRow = db.prepare(
    "SELECT bill_number FROM bills WHERE user_id = ? ORDER BY id DESC LIMIT 1"
  ).get(userId) as { bill_number: string } | undefined;
  let next = 1;
  if (maxRow) {
    const n = parseInt(maxRow.bill_number.replace(/^INV-/, ''), 10);
    if (Number.isFinite(n)) next = n + 1;
  }
  const billNumber = `INV-${next}`;

  try {
    const info = db.prepare(`
      INSERT INTO bills (user_id, bill_number, customer_name, payment_status, payment_method, total_paise)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      userId, billNumber, input.customerName ?? null,
      input.paymentStatus ?? 'unpaid', input.paymentMethod ?? 'cash', toPaise(input.total),
    );
    const billId = Number(info.lastInsertRowid);
    const insertItem = db.prepare(`
      INSERT INTO bill_items (bill_id, product, quantity, unit, unit_price_paise, subtotal_paise)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const it of input.items) {
      insertItem.run(billId, it.product, String(it.quantity), it.unit, toPaise(it.unitPrice), toPaise(it.subtotal));
    }
    const saved = getBill(userId, billId);
    if (!saved) throw new Error('Bill vanished after insert.');
    return saved;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('UNIQUE')) throw new DuplicateBillError();
    throw err;
  }
}

export function listBills(userId: number, opts: { search?: string; date?: string; limit?: number } = {}): Bill[] {
  const clauses: string[] = ['user_id = ?'];
  const params: (string | number)[] = [userId];
  if (opts.date) {
    clauses.push("date(created_at) = date(?)");
    params.push(opts.date);
  }
  if (opts.search) {
    clauses.push('(bill_number LIKE ? OR customer_name LIKE ?)');
    const like = `%${opts.search}%`;
    params.push(like, like);
  }
  params.push(opts.limit ?? 100);
  const rows = db.prepare(
    `SELECT * FROM bills WHERE ${clauses.join(' AND ')} ORDER BY id DESC LIMIT ?`
  ).all(...params) as Record<string, unknown>[];
  return rows.map(rowToBill);
}

export function getBill(userId: number, billId: number): Bill | null {
  const row = db.prepare('SELECT * FROM bills WHERE id = ? AND user_id = ?')
    .get(billId, userId) as Record<string, unknown> | undefined;
  return row ? rowToBill(row) : null;
}

export function updateBillPayment(
  userId: number, billId: number,
  paymentStatus: PaymentStatus, paymentMethod: PaymentMethod,
): Bill | null {
  const info = db.prepare(
    'UPDATE bills SET payment_status = ?, payment_method = ? WHERE id = ? AND user_id = ?'
  ).run(paymentStatus, paymentMethod, billId, userId);
  if (Number(info.changes) === 0) return null;
  return getBill(userId, billId);
}

export function getDailySummary(userId: number, date: string): DailySummary {
  const row = db.prepare(`
    SELECT
      COUNT(*) AS bill_count,
      COALESCE(SUM(total_paise), 0) AS total_sales,
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_paise ELSE 0 END), 0) AS paid,
      COALESCE(SUM(CASE WHEN payment_status = 'unpaid' THEN total_paise ELSE 0 END), 0) AS unpaid
    FROM bills WHERE user_id = ? AND date(created_at) = date(?)
  `).get(userId, date) as { bill_count: number; total_sales: number; paid: number; unpaid: number };
  return {
    billCount: Number(row.bill_count),
    totalSales: toRupees(Number(row.total_sales)),
    paidAmount: toRupees(Number(row.paid)),
    unpaidAmount: toRupees(Number(row.unpaid)),
  };
}

/* ---------------------------- purchase list ---------------------------- */

export function createPurchaseItem(
  userId: number,
  input: { product: string; quantity: number; unit: string; unitPrice: number | null },
): PurchaseItem {
  const info = db.prepare(`
    INSERT INTO purchase_items (user_id, product, quantity, unit, unit_price_paise)
    VALUES (?, ?, ?, ?, ?)
  `).run(userId, input.product, String(input.quantity), input.unit, input.unitPrice === null ? null : toPaise(input.unitPrice));
  const row = db.prepare('SELECT * FROM purchase_items WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return rowToPurchase(row);
}

function rowToPurchase(row: Record<string, unknown>): PurchaseItem {
  const price = row.unit_price_paise === null ? null : toRupees(Number(row.unit_price_paise));
  return {
    id: Number(row.id),
    product: String(row.product),
    quantity: Number(row.quantity),
    unit: String(row.unit),
    unitPrice: price,
    purchased: !!row.purchased,
    createdAt: `${String(row.created_at).replace(' ', 'T')}Z`,
  };
}

export function listPurchaseItems(userId: number): PurchaseItem[] {
  const rows = db.prepare('SELECT * FROM purchase_items WHERE user_id = ? ORDER BY purchased ASC, id DESC')
    .all(userId) as Record<string, unknown>[];
  return rows.map(rowToPurchase);
}

export function updatePurchaseItem(
  userId: number, id: number,
  patch: { product?: string; quantity?: number; unit?: string; unitPrice?: number | null; purchased?: boolean },
): PurchaseItem | null {
  const existing = db.prepare('SELECT * FROM purchase_items WHERE id = ? AND user_id = ?').get(id, userId) as Record<string, unknown> | undefined;
  if (!existing) return null;
  db.prepare(`
    UPDATE purchase_items SET
      product = ?, quantity = ?, unit = ?, unit_price_paise = ?, purchased = ?
    WHERE id = ? AND user_id = ?
  `).run(
    patch.product ?? String(existing.product),
    String(patch.quantity ?? Number(existing.quantity)),
    patch.unit ?? String(existing.unit),
    patch.unitPrice === undefined ? (existing.unit_price_paise as number | null) : (patch.unitPrice === null ? null : toPaise(patch.unitPrice)),
    patch.purchased === undefined ? (existing.purchased as number) : (patch.purchased ? 1 : 0),
    id, userId,
  );
  const row = db.prepare('SELECT * FROM purchase_items WHERE id = ?').get(id) as Record<string, unknown>;
  return rowToPurchase(row);
}

export function deletePurchaseItem(userId: number, id: number): boolean {
  const info = db.prepare('DELETE FROM purchase_items WHERE id = ? AND user_id = ?').run(id, userId);
  return Number(info.changes) > 0;
}

/* Language preference is stored client-side, so nothing persisted here for now. */
