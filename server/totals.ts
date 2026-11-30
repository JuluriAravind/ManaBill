export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface ItemInput {
  product: string;
  quantity: number;
  unit: string;
  unitPrice: number;
}

export interface PricedItem extends ItemInput {
  subtotal: number;
}

// Deterministic backend pricing: the client never sends totals.
export function priceItems(items: unknown): { items: PricedItem[]; total: number } {
  if (!Array.isArray(items) || items.length === 0) {
    throw new ValidationError('A bill needs at least one item.');
  }
  const priced = items.map((raw, i) => {
    const it = (raw ?? {}) as Record<string, unknown>;
    const product = String(it.product ?? '').trim();
    if (!product) throw new ValidationError(`Item ${i + 1}: product name is required.`);
    const quantity = Number(it.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new ValidationError(`Item ${i + 1}: quantity must be greater than zero.`);
    }
    const unitPrice = Number(it.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new ValidationError(`Item ${i + 1}: unit price is required.`);
    }
    const unit = String(it.unit ?? 'piece').trim() || 'piece';
    return { product, quantity, unit, unitPrice, subtotal: round2(quantity * unitPrice) };
  });
  const total = round2(priced.reduce((sum, it) => sum + it.subtotal, 0));
  return { items: priced, total };
}
