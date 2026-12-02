import { apiClient } from './api-client';

export const vnd = (n: number) => n.toLocaleString('vi-VN') + ' ₫';

export const ORDER_STATUS_VI: Record<string, string> = {
  draft: 'Nháp',
  unpaid: 'Chưa thu',
  partial: 'Thu một phần',
  paid: 'Đã thanh toán',
  cancelled: 'Đã huỷ',
};
export const ORDER_STATUS_TONE: Record<string, 'neutral' | 'ok' | 'warn' | 'danger'> = {
  draft: 'neutral',
  unpaid: 'danger',
  partial: 'warn',
  paid: 'ok',
  cancelled: 'neutral',
};
export const METHOD_VI: Record<string, string> = {
  cash: 'Tiền mặt',
  transfer: 'Chuyển khoản',
  card: 'Thẻ',
  prepaid: 'Thẻ trả trước',
  other: 'Khác',
};
export const METHODS = ['cash', 'transfer', 'card', 'prepaid', 'other'] as const;

export interface CatalogService { id: string; name: string; category: string | null; priceVnd: number }
export interface CatalogPackage { id: string; name: string; unit: string; qty: number; priceVnd: number; validityDays: number | null }
export interface Catalog { services: CatalogService[]; packages: CatalogPackage[] }

export interface OrderLine { id: string; kind: string; name: string; qty: number; unitPriceVnd: number; discountVnd: number; amountVnd: number }
export interface OrderPayment { id: string; method: string; amountVnd: number; paidAt: string }
export interface OrderAdjustment { id: string; kind: string; code: string | null; amountVnd: number }
export const ADJUSTMENT_KIND_VI: Record<string, string> = { voucher: 'Voucher', points: 'Đổi điểm' };
export interface Order {
  id: string; code: string; patientId: string; patientMrn?: string; status: string;
  subtotalVnd: number; totalVnd: number; paidVnd: number; remainingVnd: number; note: string | null; createdAt: string;
  staffId: string | null; staffName: string | null;
  lines: OrderLine[]; payments: OrderPayment[]; adjustments: OrderAdjustment[];
}
export type OrderSummary = Omit<Order, 'lines' | 'payments' | 'adjustments' | 'staffId' | 'staffName'>;

export async function fetchCatalog(): Promise<Catalog> {
  const { data } = await apiClient.get<Catalog>('/billing/catalog');
  return data;
}
export async function createOrder(patientId: string, note?: string): Promise<Order> {
  const { data } = await apiClient.post<Order>('/billing/orders', { patientId, note });
  return data;
}
export async function getOrder(id: string): Promise<Order> {
  const { data } = await apiClient.get<Order>(`/billing/orders/${id}`);
  return data;
}
export async function addLine(
  id: string,
  body: { serviceId?: string; packageId?: string; name?: string; unitPriceVnd?: number; qty?: number; discountVnd?: number },
): Promise<Order> {
  const { data } = await apiClient.post<Order>(`/billing/orders/${id}/lines`, body);
  return data;
}
export async function removeLine(id: string, lineId: string): Promise<Order> {
  const { data } = await apiClient.delete<Order>(`/billing/orders/${id}/lines/${lineId}`);
  return data;
}
export async function takePayment(id: string, method: string, amountVnd: number): Promise<Order> {
  const { data } = await apiClient.post<Order>(`/billing/orders/${id}/payments`, { method, amountVnd });
  return data;
}
export async function cancelOrder(id: string): Promise<void> {
  await apiClient.post(`/billing/orders/${id}/cancel`);
}
export async function applyVoucher(id: string, code: string): Promise<Order> {
  const { data } = await apiClient.post<Order>(`/billing/orders/${id}/voucher`, { code });
  return data;
}
export async function removeAdjustment(id: string, adjId: string): Promise<Order> {
  const { data } = await apiClient.delete<Order>(`/billing/orders/${id}/adjustments/${adjId}`);
  return data;
}
export async function redeemPoints(id: string, points: number): Promise<Order> {
  const { data } = await apiClient.post<Order>(`/billing/orders/${id}/redeem`, { points });
  return data;
}
export async function setOrderStaff(id: string, staffId: string | null): Promise<Order> {
  const { data } = await apiClient.put<Order>(`/billing/orders/${id}/staff`, { staffId });
  return data;
}
export async function fetchPatientOrders(patientId: string): Promise<Order[]> {
  const { data } = await apiClient.get<Order[]>(`/billing/patients/${patientId}/orders`);
  return data;
}
export async function fetchOrders(params: { status?: string; q?: string } = {}): Promise<OrderSummary[]> {
  const { data } = await apiClient.get<OrderSummary[]>('/billing/orders', { params });
  return data;
}
export async function fetchReceivables(): Promise<{ total: number; count: number; items: OrderSummary[] }> {
  const { data } = await apiClient.get('/billing/orders/receivables');
  return data;
}

export interface PatientPackage {
  id: string; name: string; total: number; used: number; remaining: number;
  expiresAt: string | null; createdAt: string;
}
export async function fetchPatientPackages(patientId: string): Promise<PatientPackage[]> {
  const { data } = await apiClient.get<PatientPackage[]>(`/billing/patients/${patientId}/packages`);
  return data;
}

/** Tải sổ thanh toán ra CSV (mở bằng Excel) — giữ Authorization header nên tải qua blob. */
export async function exportOrdersCsv(params: { status?: string; q?: string } = {}): Promise<void> {
  const res = await apiClient.get('/billing/orders/export.csv', { params, responseType: 'blob' });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'so-thanh-toan.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
