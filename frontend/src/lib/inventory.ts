import { apiClient } from './api-client';

export const MOVEMENT_KIND_VI: Record<string, string> = {
  receipt: 'Nhập kho',
  issue: 'Xuất kho',
  adjust: 'Kiểm kê',
};

export interface InventoryItem {
  id: string; code: string; name: string; unit: string; category: string | null;
  costVnd: number; reorderLevel: number; active: boolean; stock: number; lowStock: boolean; createdAt: string;
}
export interface InventoryMovement {
  id: string; kind: string; qty: number; unitCostVnd: number | null; reason: string | null; supplier: string | null; note: string | null; createdAt: string;
}
export interface InventoryItemDetail extends InventoryItem { movements: InventoryMovement[] }

export interface CreateItemBody { code?: string; name: string; unit: string; category?: string; costVnd?: number; reorderLevel?: number }
export interface UpdateItemBody { name: string; unit: string; category?: string; costVnd: number; reorderLevel: number; active: boolean }

export interface NxtRow { itemId: string; code: string; name: string; unit: string; opening: number; inQty: number; outQty: number; closing: number }

export async function fetchItems(includeInactive = false): Promise<InventoryItem[]> {
  const { data } = await apiClient.get<InventoryItem[]>('/inventory/items', { params: { includeInactive } });
  return data;
}
export async function fetchItem(id: string): Promise<InventoryItemDetail> {
  const { data } = await apiClient.get<InventoryItemDetail>(`/inventory/items/${id}`);
  return data;
}
export async function createItem(body: CreateItemBody): Promise<InventoryItemDetail> {
  const { data } = await apiClient.post<InventoryItemDetail>('/inventory/items', body);
  return data;
}
export async function updateItem(id: string, body: UpdateItemBody): Promise<InventoryItemDetail> {
  const { data } = await apiClient.patch<InventoryItemDetail>(`/inventory/items/${id}`, body);
  return data;
}
export async function receiveStock(id: string, body: { qty: number; unitCostVnd?: number; supplier?: string; note?: string }): Promise<InventoryItemDetail> {
  const { data } = await apiClient.post<InventoryItemDetail>(`/inventory/items/${id}/receive`, body);
  return data;
}
export async function issueStock(id: string, body: { qty: number; reason?: string; note?: string }): Promise<InventoryItemDetail> {
  const { data } = await apiClient.post<InventoryItemDetail>(`/inventory/items/${id}/issue`, body);
  return data;
}
export async function adjustStock(id: string, body: { countedQty: number; note?: string }): Promise<InventoryItemDetail> {
  const { data } = await apiClient.post<InventoryItemDetail>(`/inventory/items/${id}/adjust`, body);
  return data;
}
export async function fetchNxtReport(from: string, to: string): Promise<NxtRow[]> {
  const { data } = await apiClient.get<NxtRow[]>('/inventory/report', { params: { from, to } });
  return data;
}

/** Tải báo cáo NXT ra CSV (mở bằng Excel). */
export async function exportNxtCsv(from: string, to: string): Promise<void> {
  const res = await apiClient.get('/inventory/report.csv', { params: { from, to }, responseType: 'blob' });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'bao-cao-nxt.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
