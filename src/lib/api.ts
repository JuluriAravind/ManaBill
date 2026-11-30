import type { Bill, DailySummary, ParseResult, PurchaseItem, User } from '../../shared/types';

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    credentials: 'same-origin',
    ...options,
  });
  const data = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok) {
    const err = new Error(String(data.error ?? 'Request failed'));
    Object.assign(err, { status: res.status, code: data.code });
    throw err;
  }
  return data as T;
}

export const api = {
  me: () => request<{ user: User }>('/api/auth/me').then((d) => d.user),
  register: (phone: string, password: string, shopName: string) =>
    request<{ user: User }>('/api/auth/register', { method: 'POST', body: JSON.stringify({ phone, password, shopName }) }).then((d) => d.user),
  login: (phone: string, password: string) =>
    request<{ user: User }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password }) }).then((d) => d.user),
  demo: () => request<{ user: User }>('/api/auth/demo', { method: 'POST' }).then((d) => d.user),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  streamUrl: (lang: string) => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/voice/stream?lang=${lang}`,
  transcribe: (audioBase64: string, mimeType: string, language: string) =>
    request<{ transcript: string }>('/api/voice/transcribe', { method: 'POST', body: JSON.stringify({ audioBase64, mimeType, language }) }),
  parse: (transcript: string) =>
    request<ParseResult>('/api/voice/parse', { method: 'POST', body: JSON.stringify({ transcript }) }),
  speak: async (text: string, language: string): Promise<Blob> => {
    const res = await fetch('/api/voice/speak', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ text, language }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({})) as Record<string, unknown>;
      const err = new Error(String(data.error ?? 'TTS failed'));
      Object.assign(err, { status: res.status, code: data.code });
      throw err;
    }
    return res.blob();
  },

  createBill: (payload: {
    items: { product: string; quantity: number; unit: string; unitPrice: number }[];
    customerName: string | null;
    paymentStatus: string;
    paymentMethod: string;
    confirmed: boolean;
  }) => request<{ bill: Bill }>('/api/bills', { method: 'POST', body: JSON.stringify(payload) }).then((d) => d.bill),
  listBills: (params: { search?: string; date?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.date) qs.set('date', params.date);
    return request<{ bills: Bill[] }>(`/api/bills?${qs.toString()}`).then((d) => d.bills);
  },
  getBill: (id: number) => request<{ bill: Bill }>(`/api/bills/${id}`).then((d) => d.bill),
  updatePayment: (id: number, paymentStatus: string, paymentMethod: string) =>
    request<{ bill: Bill }>(`/api/bills/${id}/payment`, { method: 'PATCH', body: JSON.stringify({ paymentStatus, paymentMethod }) }).then((d) => d.bill),
  summary: (date: string) => request<DailySummary>(`/api/bills/summary?date=${date}`),

  addPurchases: (items: { product: string; quantity: number; unit: string; unitPrice: number | null }[]) =>
    request<{ items: PurchaseItem[] }>('/api/purchases', { method: 'POST', body: JSON.stringify({ items }) }).then((d) => d.items),
  listPurchases: () => request<{ items: PurchaseItem[] }>('/api/purchases').then((d) => d.items),
  updatePurchase: (id: number, patch: Partial<{ product: string; quantity: number; unit: string; unitPrice: number | null; purchased: boolean }>) =>
    request<{ item: PurchaseItem }>(`/api/purchases/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }).then((d) => d.item),
  deletePurchase: (id: number) => request<{ ok: boolean }>(`/api/purchases/${id}`, { method: 'DELETE' }),
};
