export type Language = 'te' | 'hi' | 'en';
export type PaymentStatus = 'paid' | 'unpaid';
export type PaymentMethod = 'cash' | 'upi' | 'other';

export type MissingField = 'product' | 'quantity' | 'unit' | 'unitPrice';

export interface ParsedItem {
  product: string;
  quantity: number | null;
  unit: string | null;
  unitPrice: number | null;
  missing: MissingField[];
}

export interface ParseResult {
  transcript: string;
  items: ParsedItem[];
}

export interface BillItemInput {
  product: string;
  quantity: number;
  unit: string;
  unitPrice: number;
}

export interface BillItem extends BillItemInput {
  id: number;
  subtotal: number;
}

export interface Bill {
  id: number;
  billNumber: string;
  customerName: string | null;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  total: number;
  createdAt: string;
  items: BillItem[];
}

export interface DailySummary {
  billCount: number;
  totalSales: number;
  paidAmount: number;
  unpaidAmount: number;
}

export interface PurchaseItem {
  id: number;
  product: string;
  quantity: number;
  unit: string;
  unitPrice: number | null;
  purchased: boolean;
  createdAt: string;
}

export interface User {
  id: number;
  shopName: string;
  phone: string;
  isDemo: boolean;
}
