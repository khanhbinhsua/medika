import { apiClient } from './api-client';

export const LOYALTY_KIND_VI: Record<string, string> = {
  earn: 'Tích điểm',
  redeem: 'Đổi điểm',
  adjust: 'Điều chỉnh',
};

export interface LoyaltySettings { earnPerVnd: number; redeemVndPerPoint: number }
export interface LoyaltyTxn { id: string; points: number; kind: string; orderId: string | null; note: string | null; createdAt: string }
export interface LoyaltyAccount { balance: number; settings: LoyaltySettings; transactions: LoyaltyTxn[] }

export async function fetchLoyalty(patientId: string): Promise<LoyaltyAccount> {
  const { data } = await apiClient.get<LoyaltyAccount>(`/loyalty/patients/${patientId}`);
  return data;
}
export async function adjustPoints(patientId: string, points: number, note?: string): Promise<LoyaltyAccount> {
  const { data } = await apiClient.post<LoyaltyAccount>(`/loyalty/patients/${patientId}/adjust`, { points, note });
  return data;
}
