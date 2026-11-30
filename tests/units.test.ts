import { describe, it, expect } from 'vitest';
import { priceItems, ValidationError, round2 } from '../server/totals';
import { numberToWordsIndian, rupeesInWords } from '../server/num2words';
import { parseSpeech } from '../server/parse/speechParser';

describe('priceItems', () => {
  it('calculates subtotal and total deterministically', () => {
    const r = priceItems([
      { product: 'Tomatoes', quantity: 3, unit: 'kg', unitPrice: 30 },
      { product: 'Onions', quantity: 2.5, unit: 'kg', unitPrice: 20 },
    ]);
    expect(r.items[0].subtotal).toBe(90);
    expect(r.items[1].subtotal).toBe(50);
    expect(r.total).toBe(140);
  });

  it('rounds to two decimals to avoid float drift', () => {
    const r = priceItems([{ product: 'A', quantity: 3, unit: 'kg', unitPrice: 0.1 }]);
    expect(r.total).toBe(0.3);
    expect(round2(0.1 + 0.2)).toBe(0.3);
  });

  it('rejects empty item lists', () => {
    expect(() => priceItems([])).toThrow(ValidationError);
  });

  it('rejects missing product names', () => {
    expect(() => priceItems([{ product: '', quantity: 1, unit: 'kg', unitPrice: 5 }])).toThrow(ValidationError);
  });

  it('rejects zero or negative quantity', () => {
    expect(() => priceItems([{ product: 'A', quantity: 0, unit: 'kg', unitPrice: 5 }])).toThrow(ValidationError);
  });

  it('rejects missing unit price', () => {
    expect(() => priceItems([{ product: 'A', quantity: 1, unit: 'kg', unitPrice: Number.NaN }])).toThrow(ValidationError);
  });

  it('never trusts client-supplied totals (they are not part of input)', () => {
    const r = priceItems([{ product: 'A', quantity: 2, unit: 'kg', unitPrice: 10 }]);
    expect(r.total).toBe(20);
  });
});

describe('numberToWordsIndian', () => {
  it('converts common bill totals', () => {
    expect(numberToWordsIndian(0)).toBe('zero');
    expect(numberToWordsIndian(90)).toBe('ninety');
    expect(numberToWordsIndian(115)).toBe('one hundred and fifteen');
    expect(numberToWordsIndian(1000)).toBe('one thousand');
    expect(numberToWordsIndian(1500)).toBe('one thousand five hundred');
    expect(numberToWordsIndian(100000)).toBe('one lakh');
    expect(numberToWordsIndian(25000000)).toBe('two crore fifty lakh');
  });

  it('spells rupees and paise', () => {
    expect(rupeesInWords(90)).toBe('ninety rupees');
    expect(rupeesInWords(1)).toBe('one rupee');
    expect(rupeesInWords(10.5)).toBe('ten rupees and fifty paise');
  });
});

describe('parseSpeech (English)', () => {
  it('parses the spec example', () => {
    const r = parseSpeech('Three kilos of tomatoes at thirty rupees per kilo.');
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ product: 'tomatoes', quantity: 3, unit: 'kg', unitPrice: 30, missing: [] });
  });

  it('parses digits and multiple items', () => {
    const r = parseSpeech('2 kg onions at 20 rupees and 1.5 kg carrots at 40 rupees');
    expect(r.items).toHaveLength(2);
    expect(r.items[0]).toMatchObject({ product: 'onions', quantity: 2, unit: 'kg', unitPrice: 20 });
    expect(r.items[1]).toMatchObject({ product: 'carrots', quantity: 1.5, unit: 'kg', unitPrice: 40 });
  });

  it('flags missing price instead of guessing', () => {
    const r = parseSpeech('two kilos of onions');
    expect(r.items[0].unitPrice).toBeNull();
    expect(r.items[0].missing).toContain('unitPrice');
  });

  it('flags missing quantity instead of guessing', () => {
    const r = parseSpeech('tomatoes at thirty rupees per kilo');
    expect(r.items[0].quantity).toBeNull();
    expect(r.items[0].missing).toContain('quantity');
  });
});

describe('parseSpeech (romanized Hindi/Telugu)', () => {
  it('parses romanized Hindi with native numerals', () => {
    const r = parseSpeech('rendu kilo onions, kilo bees rupaye');
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ product: 'onions', quantity: 2, unit: 'kg', unitPrice: 20 });
  });

  it('parses romanized Telugu with rupayalu suffix', () => {
    const r = parseSpeech('mudu kilos tamatalu kilo muppai rupayalu');
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ product: 'tamatalu', quantity: 3, unit: 'kg', unitPrice: 30 });
  });

  it('parses Telugu native script', () => {
    const r = parseSpeech('మూడు కిలోల టమాటాలు కిలో ముప్పై రూపాయలు');
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ product: 'టమాటాలు', quantity: 3, unit: 'kg', unitPrice: 30 });
  });

  it('parses Hindi native script', () => {
    const r = parseSpeech('तीन किलो टमाटर, किलो तीस रुपये');
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ quantity: 3, unit: 'kg', unitPrice: 30 });
  });

  it('parses the purchase-list example', () => {
    const r = parseSpeech('Add 15 kilos of tomatoes and 10 kilos of potatoes.');
    expect(r.items).toHaveLength(2);
    expect(r.items[0]).toMatchObject({ product: 'tomatoes', quantity: 15, unit: 'kg' });
    expect(r.items[1]).toMatchObject({ product: 'potatoes', quantity: 10, unit: 'kg' });
  });
});
