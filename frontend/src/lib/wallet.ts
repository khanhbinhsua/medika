import { apiClient } from './api-client';

export const WALLET_KIND_VI: Record<string, string> = {
  topup: 'Nạp tiền',
  bonus: 'Tiền tặng',
  spend: 'Chi tiêu',
  transfer_in: 'Nhận chuyển',
  transfer_out: 'Chuyển đi',
  adjust: 'Điều chỉnh',
};

export interface WalletTxn { id: string; amountVnd: number; kind: string; orderId: string | null; note: string | null; createdAt: string }
export interface WalletAccount { balance: number; locked: boolean; transactions: WalletTxn[] }

export async function fetchWallet(patientId: string): Promise<WalletAccount> {
  const { data } = await apiClient.get<WalletAccount>(`/wallet/patients/${patientId}`);
  return data;
}
export async function topupWallet(patientId: string, amountVnd: number, bonusVnd?: number, note?: string): Promise<WalletAccount> {
  const { data } = await apiClient.post<WalletAccount>(`/wallet/patients/${patientId}/topup`, { amountVnd, bonusVnd, note });
  return data;
}
export async function transferWallet(patientId: string, toPatientId: string, amountVnd: number): Promise<WalletAccount> {
  const { data } = await apiClient.post<WalletAccount>(`/wallet/patients/${patientId}/transfer`, { toPatientId, amountVnd });
  return data;
}
export async function setWalletLock(patientId: string, locked: boolean): Promise<WalletAccount> {
  const { data } = await apiClient.post<WalletAccount>(`/wallet/patients/${patientId}/lock`, { locked });
  return data;
}
