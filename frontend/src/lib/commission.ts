import { apiClient } from './api-client';

export const COMMISSION_KIND_VI: Record<string, string> = { sale: 'Bán hàng', referral: 'Giới thiệu' };
export const COMMISSION_STATUS_VI: Record<string, string> = { pending: 'Chờ chi', paid: 'Đã chi' };

export interface Staff { id: string; fullName: string; role: string }
export interface Rate extends Staff { ratePct: number }
export interface CommissionEntry {
  id: string; kind: string; orderId: string | null; orderCode: string | null;
  earnerUserId: string | null; earnerReferrerId: string | null; earnerName: string | null;
  baseVnd: number; ratePct: number; amountVnd: number; status: string; note: string | null; createdAt: string; paidAt: string | null;
}
export interface CommissionReportRow {
  earnerKey: string; earnerName: string; kind: string; pendingVnd: number; paidVnd: number; totalVnd: number; count: number;
}

export async function fetchStaff(): Promise<Staff[]> {
  const { data } = await apiClient.get<Staff[]>('/commission/staff');
  return data;
}
export async function fetchRates(): Promise<Rate[]> {
  const { data } = await apiClient.get<Rate[]>('/commission/rates');
  return data;
}
export async function saveRates(rates: { userId: string; ratePct: number }[]): Promise<Rate[]> {
  const { data } = await apiClient.put<Rate[]>('/commission/rates', { rates });
  return data;
}
export async function fetchEntries(params: { from?: string; to?: string; status?: string } = {}): Promise<CommissionEntry[]> {
  const { data } = await apiClient.get<CommissionEntry[]>('/commission/entries', { params });
  return data;
}
export async function markEntryPaid(id: string): Promise<CommissionEntry> {
  const { data } = await apiClient.post<CommissionEntry>(`/commission/entries/${id}/mark-paid`);
  return data;
}
export async function fetchCommissionReport(from: string, to: string): Promise<CommissionReportRow[]> {
  const { data } = await apiClient.get<CommissionReportRow[]>('/commission/report', { params: { from, to } });
  return data;
}
export async function exportCommissionCsv(from: string, to: string): Promise<void> {
  const res = await apiClient.get('/commission/report.csv', { params: { from, to }, responseType: 'blob' });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'bao-cao-hoa-hong.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
