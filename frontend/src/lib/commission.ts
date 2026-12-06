import { apiClient } from './api-client';

export const COMMISSION_KIND_VI: Record<string, string> = { sale: 'Bán hàng', referral: 'Giới thiệu' };
export const COMMISSION_STATUS_VI: Record<string, string> = { pending: 'Chờ chi', paid: 'Đã chi' };

export type CommissionMethod = 'revenue' | 'per_case' | 'revenue_first';
export const COMMISSION_METHOD_VI: Record<CommissionMethod, string> = {
  revenue: '% doanh thu',
  per_case: 'Số tiền / đơn',
  revenue_first: '% doanh thu đơn đầu',
};

export interface Staff { id: string; fullName: string; role: string }
export interface Rate extends Staff { ratePct: number; method: CommissionMethod; perCaseVnd: number }

export interface StaffKpi {
  staffId: string; staffName: string; ordersAssigned: number; ordersPaid: number;
  closeRatePct: number; revenueVnd: number; commissionVnd: number;
}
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
export async function saveRates(rates: { userId: string; ratePct: number; method?: CommissionMethod; perCaseVnd?: number }[]): Promise<Rate[]> {
  const { data } = await apiClient.put<Rate[]>('/commission/rates', { rates });
  return data;
}
export async function fetchStaffKpi(from: string, to: string): Promise<StaffKpi[]> {
  const { data } = await apiClient.get<StaffKpi[]>('/commission/staff-kpi', { params: { from, to } });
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
export interface CommissionSettings { referralRatePct: number }
export interface Referrer { id: string; name: string; phone: string | null; note: string | null; active: boolean; createdAt: string }
export interface PatientReferral { kind: string; referrerPatientId: string | null; referrerId: string | null; referrerName: string | null; rewardedAt: string | null }

export async function fetchSettings(): Promise<CommissionSettings> {
  const { data } = await apiClient.get<CommissionSettings>('/commission/settings');
  return data;
}
export async function saveSettings(referralRatePct: number): Promise<CommissionSettings> {
  const { data } = await apiClient.put<CommissionSettings>('/commission/settings', { referralRatePct });
  return data;
}
export async function fetchReferrers(includeInactive = false): Promise<Referrer[]> {
  const { data } = await apiClient.get<Referrer[]>('/commission/referrers', { params: { includeInactive } });
  return data;
}
export async function createReferrer(body: { name: string; phone?: string; note?: string }): Promise<Referrer> {
  const { data } = await apiClient.post<Referrer>('/commission/referrers', body);
  return data;
}
export async function updateReferrer(id: string, body: { name: string; phone?: string; note?: string; active?: boolean }): Promise<Referrer> {
  const { data } = await apiClient.patch<Referrer>(`/commission/referrers/${id}`, body);
  return data;
}
export async function fetchPatientReferral(patientId: string): Promise<PatientReferral | null> {
  const { data } = await apiClient.get<PatientReferral | null>(`/commission/patients/${patientId}/referral`);
  return data;
}
export async function setPatientReferral(patientId: string, body: { kind: 'patient' | 'external'; referrerPatientId?: string; referrerId?: string }): Promise<PatientReferral> {
  const { data } = await apiClient.put<PatientReferral>(`/commission/patients/${patientId}/referral`, body);
  return data;
}
export async function clearPatientReferral(patientId: string): Promise<void> {
  await apiClient.delete(`/commission/patients/${patientId}/referral`);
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
