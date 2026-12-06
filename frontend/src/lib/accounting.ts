import { apiClient } from './api-client';

export type SupplierInvoiceStatus = 'open' | 'partial' | 'paid' | 'cancelled';
export type CashDirection = 'in' | 'out';

export interface Supplier {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  note: string | null;
  active: boolean;
  outstandingVnd: number;
}

export interface SupplierInvoice {
  id: string;
  code: string;
  supplierId: string;
  supplierName: string;
  description: string;
  amountVnd: number;
  paidVnd: number;
  remainingVnd: number;
  status: SupplierInvoiceStatus;
  invoiceDate: string;
  dueDate: string | null;
  createdAt: string;
}

export interface CashEntry {
  id: string;
  direction: CashDirection;
  amountVnd: number;
  category: string;
  note: string | null;
  refType: string | null;
  refId: string | null;
  entryDate: string;
  createdByName: string;
  createdAt: string;
}

export interface CashBook {
  entries: CashEntry[];
  totalIn: number;
  totalOut: number;
  net: number;
  balanceAllTime: number;
}

export const INVOICE_STATUS_LABELS: Record<SupplierInvoiceStatus, string> = {
  open: 'Chưa trả',
  partial: 'Trả một phần',
  paid: 'Đã trả đủ',
  cancelled: 'Đã huỷ',
};

/** Gợi ý loại thu/chi cho sổ quỹ. */
export const CASH_CATEGORIES_IN = ['Thu khác', 'Hoàn tiền NCC', 'Góp vốn', 'Thu nợ'];
export const CASH_CATEGORIES_OUT = ['Chi lương', 'Chi vật tư', 'Chi mặt bằng', 'Chi điện nước', 'Chi khác'];

export function formatVnd(n: number): string {
  return n.toLocaleString('vi-VN') + '₫';
}

// ── Nhà cung cấp ──
export async function listSuppliers(includeInactive = false) {
  const { data } = await apiClient.get<Supplier[]>('/accounting/suppliers', {
    params: includeInactive ? { includeInactive: true } : {},
  });
  return data;
}
export async function createSupplier(input: Record<string, unknown>) {
  const { data } = await apiClient.post<Supplier>('/accounting/suppliers', input);
  return data;
}
export async function updateSupplier(id: string, input: Record<string, unknown>) {
  const { data } = await apiClient.patch<Supplier>(`/accounting/suppliers/${id}`, input);
  return data;
}

// ── Công nợ NCC ──
export async function listInvoices(params: Record<string, string | undefined> = {}) {
  const { data } = await apiClient.get<SupplierInvoice[]>('/accounting/invoices', { params });
  return data;
}
export async function createInvoice(input: Record<string, unknown>) {
  const { data } = await apiClient.post<SupplierInvoice>('/accounting/invoices', input);
  return data;
}
export async function payInvoice(id: string, input: Record<string, unknown>) {
  const { data } = await apiClient.post<SupplierInvoice>(`/accounting/invoices/${id}/pay`, input);
  return data;
}

// ── Sổ quỹ ──
export async function fetchCashBook(params: Record<string, string | undefined> = {}) {
  const { data } = await apiClient.get<CashBook>('/accounting/cash', { params });
  return data;
}
export async function createCashEntry(input: Record<string, unknown>) {
  const { data } = await apiClient.post<CashEntry>('/accounting/cash', input);
  return data;
}

// ── Chốt sổ ──
export async function fetchClosedPeriods() {
  const { data } = await apiClient.get<string[]>('/accounting/periods');
  return data;
}
export async function closePeriod(period: string) {
  await apiClient.post('/accounting/periods/close', { period });
}
export async function reopenPeriod(period: string) {
  await apiClient.post('/accounting/periods/reopen', { period });
}
