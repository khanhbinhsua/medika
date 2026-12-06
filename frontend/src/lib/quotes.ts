import { apiClient } from './api-client';

export const QUOTE_STATUS_VI: Record<string, string> = {
  draft: 'Nháp',
  sent: 'Đã gửi khách',
  accepted: 'Khách đã chốt',
  rejected: 'Từ chối',
  converted: 'Đã lên đơn',
};
export const QUOTE_STATUS_TONE: Record<string, 'neutral' | 'ok' | 'warn' | 'danger'> = {
  draft: 'neutral',
  sent: 'warn',
  accepted: 'ok',
  rejected: 'danger',
  converted: 'ok',
};

export interface QuoteLine {
  id: string; kind: string; name: string; qty: number; unitPriceVnd: number; discountVnd: number; amountVnd: number;
}
export interface Quote {
  id: string; code: string; patientId: string; patientMrn?: string; status: string;
  validUntil: string | null; note: string | null; totalVnd: number;
  convertedOrderId: string | null; convertedOrderCode: string | null;
  staffId: string | null; staffName: string | null;
  createdAt: string; lines: QuoteLine[];
}
export type QuoteSummary = Omit<Quote, 'lines'>;

export async function fetchQuotes(params: { status?: string; q?: string } = {}): Promise<QuoteSummary[]> {
  const { data } = await apiClient.get<QuoteSummary[]>('/quotes', { params });
  return data;
}
export async function fetchQuote(id: string): Promise<Quote> {
  const { data } = await apiClient.get<Quote>(`/quotes/${id}`);
  return data;
}
export async function createQuote(body: { patientId: string; note?: string; validUntil?: string; staffId?: string }): Promise<Quote> {
  const { data } = await apiClient.post<Quote>('/quotes', body);
  return data;
}
export async function updateQuote(id: string, body: { note?: string | null; validUntil?: string | null; staffId?: string | null }): Promise<Quote> {
  const { data } = await apiClient.patch<Quote>(`/quotes/${id}`, body);
  return data;
}
export async function addQuoteLine(
  id: string,
  body: { serviceId?: string; packageId?: string; name?: string; unitPriceVnd?: number; qty?: number; discountVnd?: number },
): Promise<Quote> {
  const { data } = await apiClient.post<Quote>(`/quotes/${id}/lines`, body);
  return data;
}
export async function removeQuoteLine(id: string, lineId: string): Promise<Quote> {
  const { data } = await apiClient.delete<Quote>(`/quotes/${id}/lines/${lineId}`);
  return data;
}
export async function setQuoteStatus(id: string, status: 'draft' | 'sent' | 'accepted' | 'rejected'): Promise<Quote> {
  const { data } = await apiClient.put<Quote>(`/quotes/${id}/status`, { status });
  return data;
}
export async function convertQuote(id: string): Promise<{ orderId: string; orderCode: string }> {
  const { data } = await apiClient.post<{ orderId: string; orderCode: string }>(`/quotes/${id}/convert`);
  return data;
}
export async function deleteQuote(id: string): Promise<void> {
  await apiClient.delete(`/quotes/${id}`);
}
