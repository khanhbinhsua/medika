import { apiClient } from './api-client';

export const DISCOUNT_TYPE_VI: Record<string, string> = { percent: 'Phần trăm', fixed: 'Số tiền' };

export interface Voucher {
  id: string; code: string; campaign: string | null; discountType: string;
  percent: number | null; amountVnd: number | null; maxDiscountVnd: number | null; minOrderVnd: number;
  validFrom: string | null; validTo: string | null;
  usageLimit: number | null; usedCount: number; perPatientLimit: number | null;
  active: boolean; createdAt: string;
}

export interface CreateVoucherBody {
  code?: string;
  campaign?: string;
  discountType: 'percent' | 'fixed';
  percent?: number;
  amountVnd?: number;
  maxDiscountVnd?: number;
  minOrderVnd?: number;
  validFrom?: string;
  validTo?: string;
  usageLimit?: number;
  perPatientLimit?: number;
}

export async function fetchVouchers(): Promise<Voucher[]> {
  const { data } = await apiClient.get<Voucher[]>('/vouchers');
  return data;
}
export async function createVoucher(body: CreateVoucherBody): Promise<Voucher> {
  const { data } = await apiClient.post<Voucher>('/vouchers', body);
  return data;
}
export async function setVoucherActive(id: string, active: boolean): Promise<Voucher> {
  const { data } = await apiClient.patch<Voucher>(`/vouchers/${id}`, { active });
  return data;
}

export function voucherValueLabel(v: Voucher): string {
  if (v.discountType === 'percent') {
    return `${v.percent}%` + (v.maxDiscountVnd ? ` (tối đa ${v.maxDiscountVnd.toLocaleString('vi-VN')}₫)` : '');
  }
  return `${(v.amountVnd ?? 0).toLocaleString('vi-VN')}₫`;
}
