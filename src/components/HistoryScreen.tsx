import { useEffect, useState } from 'react';
import { Search, Download, Eye, X, CheckCircle2, Clock } from 'lucide-react';
import type { Bill, DailySummary } from '../../shared/types';
import { api } from '../lib/api';
import { useLang } from '../i18n/LanguageContext';

export function HistoryScreen() {
  const { t } = useLang();
  const [bills, setBills] = useState<Bill[] | null>(null);
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [detail, setDetail] = useState<Bill | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [b, s] = await Promise.all([
        api.listBills({ search: search || undefined, date: dateFilter || undefined }),
        api.summary(dateFilter || new Date().toISOString().slice(0, 10)),
      ]);
      setBills(b);
      setSummary(s);
    } catch {
      setError(t('networkError'));
      setBills([]);
    }
  };

  useEffect(() => {
    const timer = setTimeout(load, search || dateFilter ? 300 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, dateFilter]);

  const markPaid = async (bill: Bill) => {
    const updated = await api.updatePayment(bill.id, 'paid', bill.paymentMethod);
    setDetail(updated);
    load();
  };

  const rupee = (v: number) => `₹${v.toFixed(2)}`;

  return (
    <div className="p-4 max-w-lg mx-auto">
      {/* summary */}
      <div className="bg-emerald-700 rounded-3xl p-5 text-white shadow-lg">
        <p className="text-emerald-100 text-sm font-medium">{t('dailySummary')}</p>
        <div className="mt-3 grid grid-cols-3 gap-3 text-center">
          <div>
            <p className="text-2xl font-extrabold">{summary ? summary.billCount : '–'}</p>
            <p className="text-xs text-emerald-100">{t('billsToday')}</p>
          </div>
          <div>
            <p className="text-2xl font-extrabold">{summary ? rupee(summary.totalSales) : '–'}</p>
            <p className="text-xs text-emerald-100">{t('salesToday')}</p>
          </div>
          <div>
            <p className="text-2xl font-extrabold">{summary ? rupee(summary.paidAmount) : '–'}</p>
            <p className="text-xs text-emerald-100">{t('receivedToday')}</p>
          </div>
        </div>
        {summary && summary.unpaidAmount > 0 && (
          <p className="mt-3 text-sm text-amber-200 bg-white/10 rounded-lg px-3 py-2">
            {t('dueToday')}: {rupee(summary.unpaidAmount)}
          </p>
        )}
      </div>

      {/* search + filter */}
      <div className="mt-4 flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('search')}
            className="w-full rounded-xl border border-gray-300 bg-white pl-10 pr-3 py-3 text-base focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="rounded-xl border border-gray-300 bg-white px-3 py-3 text-base focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
      </div>

      {error && <p className="mt-3 text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{error}</p>}

      {/* bills list */}
      <div className="mt-4 space-y-3 pb-24">
        {bills === null && <p className="text-center text-gray-500 py-8">{t('processing')}</p>}
        {bills !== null && bills.length === 0 && (
          <p className="text-center text-gray-500 py-8">{t('noBills')}</p>
        )}
        {bills?.map((bill) => (
          <div key={bill.id} className="bg-white rounded-2xl shadow p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-bold text-gray-900">{bill.billNumber}</p>
                <p className="text-xs text-gray-500">
                  {new Date(bill.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                  {bill.customerName ? ` · ${bill.customerName}` : ''}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xl font-extrabold text-gray-900">{rupee(bill.total)}</p>
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                  bill.paymentStatus === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                }`}>
                  {bill.paymentStatus === 'paid' ? <CheckCircle2 className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                  {t(bill.paymentStatus)} · {t(bill.paymentMethod)}
                </span>
              </div>
            </div>
            <p className="mt-2 text-sm text-gray-600 truncate">
              {bill.items.map((i) => `${i.product} ${i.quantity}${i.unit}`).join(', ')}
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => setDetail(bill)}
                className="flex-1 flex items-center justify-center gap-1 rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition"
              >
                <Eye className="h-4 w-4" /> {t('viewDetails')}
              </button>
              {bill.paymentStatus !== 'paid' && (
                <button
                  type="button"
                  onClick={() => markPaid(bill)}
                  className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 transition"
                >
                  {t('markPaid')}
                </button>
              )}
              <a
                href={`/api/bills/${bill.id}/receipt.pdf`}
                className="flex items-center justify-center gap-1 rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition"
              >
                <Download className="h-4 w-4" /> PDF
              </a>
            </div>
          </div>
        ))}
      </div>

      {/* detail sheet */}
      {detail && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" onClick={() => setDetail(null)}>
          <div
            className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xl font-bold text-gray-900">{detail.billNumber}</h3>
              <button type="button" onClick={() => setDetail(null)} aria-label={t('cancel')}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            {detail.customerName && <p className="text-gray-600">{detail.customerName}</p>}
            <p className="text-sm text-gray-500">
              {new Date(detail.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
            </p>
            <div className="mt-4 divide-y divide-gray-100">
              {detail.items.map((i) => (
                <div key={i.id} className="flex justify-between py-2 text-sm">
                  <span className="text-gray-800">{i.product}</span>
                  <span className="text-gray-500">{i.quantity} {i.unit} × {rupee(i.unitPrice)}</span>
                  <span className="font-semibold text-gray-900">{rupee(i.subtotal)}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 flex justify-between border-t border-gray-200 pt-3">
              <span className="font-bold text-gray-900">{t('total')}</span>
              <span className="text-2xl font-extrabold text-emerald-800">{rupee(detail.total)}</span>
            </div>
            <p className="mt-2 text-xs text-gray-500">
              {t('paymentStatus')}: {t(detail.paymentStatus)} · {t(detail.paymentMethod)}
            </p>
            <a
              href={`/api/bills/${detail.id}/receipt.pdf`}
              className="mt-4 flex items-center justify-center gap-2 w-full rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white hover:bg-emerald-700 transition"
            >
              <Download className="h-5 w-5" /> {t('downloadPdf')}
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
