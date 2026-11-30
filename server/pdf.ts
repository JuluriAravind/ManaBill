import PDFDocument from 'pdfkit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Bill } from '../shared/types.js';
import { rupeesInWords } from './num2words.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// NotoSansTelugu covers Telugu script and digits but NOT Latin letters.
// We use Helvetica (built into PDFKit) for English text and switch to
// NotoSansTelugu only for content that may contain Telugu/Devanagari script
// (product names, shop name, customer name).
const FONT_TELUGU = path.join(__dirname, 'fonts', 'NotoSansTelugu-Regular.ttf');

/** True if text contains Telugu or Devanagari characters. */
function hasIndic(text: string): boolean {
  return /[\u0C00-\u0C7F\u0900-\u097F]/.test(text);
}

/** Pick the right font for user-supplied text (may be Indic or Latin). */
function fontFor(text: string): string {
  return hasIndic(text) ? 'Telugu' : 'Helvetica';
}

export function renderBillPdf(bill: Bill, shopName: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.registerFont('Telugu', FONT_TELUGU);

    // Header — shop name may be in Telugu or English
    const name = shopName || 'ManaBill';
    doc.font(fontFor(name)).fontSize(22).fillColor('#166534')
      .text(name, { align: 'left' });
    doc.font('Helvetica').fontSize(10).fillColor('#4b5563')
      .text('Voice-powered billing \u00B7 ManaBill', { align: 'left' });
    doc.moveTo(48, doc.y + 6).lineTo(547, doc.y + 6).strokeColor('#d1d5db').stroke();
    doc.moveDown(1);

    doc.font('Helvetica').fontSize(14).fillColor('#111827')
      .text(`Receipt ${bill.billNumber}`);
    doc.font('Helvetica').fontSize(10).fillColor('#4b5563')
      .text(`Date: ${new Date(bill.createdAt).toLocaleString('en-IN')}`);
    if (bill.customerName) {
      const custFont = fontFor(bill.customerName);
      doc.font('Helvetica').text('Customer: ', { continued: true });
      doc.font(custFont).text(bill.customerName);
    }
    doc.moveDown(0.8);

    // Items table header
    const tableTop = doc.y;
    doc.font('Helvetica').fontSize(10).fillColor('#111827');
    doc.text('Item', 48, tableTop);
    doc.text('Qty', 260, tableTop, { width: 60, align: 'right' });
    doc.text('Rate', 330, tableTop, { width: 90, align: 'right' });
    doc.text('Amount', 440, tableTop, { width: 107, align: 'right' });
    doc.moveDown(0.5);
    let y = doc.y + 4;

    // Item rows — product name may be Indic, everything else is Latin
    doc.fontSize(10);
    for (const item of bill.items) {
      doc.font(fontFor(item.product)).fillColor('#111827')
        .text(item.product, 48, y, { width: 200 });
      doc.font('Helvetica')
        .text(`${item.quantity} ${item.unit}`, 260, y, { width: 60, align: 'right' });
      doc.text(`Rs ${item.unitPrice.toFixed(2)}`, 330, y, { width: 90, align: 'right' });
      doc.text(`Rs ${item.subtotal.toFixed(2)}`, 440, y, { width: 107, align: 'right' });
      y += 20;
    }

    y += 8;
    doc.moveTo(48, y).lineTo(547, y).strokeColor('#d1d5db').stroke();
    y += 12;
    doc.font('Helvetica').fontSize(13).fillColor('#111827');
    doc.text('Total', 330, y, { width: 90, align: 'right' });
    doc.text(`Rs ${bill.total.toFixed(2)}`, 440, y, { width: 107, align: 'right' });
    y += 22;

    doc.font('Helvetica').fontSize(9).fillColor('#6b7280')
      .text(`(${rupeesInWords(bill.total)} only)`, 48, y);
    y += 24;

    doc.font('Helvetica').fontSize(10).fillColor('#111827')
      .text(`Payment: ${bill.paymentStatus.toUpperCase()} via ${bill.paymentMethod.toUpperCase()}`, 48, y);
    y += 22;
    doc.font('Helvetica').fontSize(8).fillColor('#9ca3af')
      .text('UPI payments must be confirmed in your UPI app. This receipt does not verify payment.',
        48, y, { width: 499 });

    doc.end();
  });
}
