import { apiClient } from './api-client';

export const MOVEMENT_KIND_VI: Record<string, string> = {
  receipt: 'Nhập kho',
  issue: 'Xuất kho',
  adjust: 'Kiểm kê',
  transfer_in: 'Chuyển đến',
  transfer_out: 'Chuyển đi',
};

export type PurchaseRequestStatus = 'pending' | 'approved' | 'rejected' | 'received' | 'cancelled';
export const REQUEST_STATUS_VI: Record<PurchaseRequestStatus, string> = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Từ chối',
  received: 'Đã nhận',
  cancelled: 'Đã huỷ',
};

export interface Warehouse { id: string; code: string; name: string; branchId: string | null; isDefault: boolean; active: boolean }
export interface WarehouseStock { warehouseId: string; code: string; name: string; stock: number }

export interface InventoryItem {
  id: string; code: string; name: string; unit: string; category: string | null;
  costVnd: number; reorderLevel: number; active: boolean; stock: number; lowStock: boolean; createdAt: string;
}
export interface InventoryMovement {
  id: string; kind: string; qty: number; unitCostVnd: number | null; reason: string | null; supplier: string | null; note: string | null; warehouseName: string | null; createdAt: string;
}
export interface InventoryItemDetail extends InventoryItem { movements: InventoryMovement[]; stockByWarehouse: WarehouseStock[] }

export interface RequestLine { id: string; itemId: string; itemName: string; itemUnit: string; qty: number; estUnitCostVnd: number | null }
export interface PurchaseRequest {
  id: string; code: string; warehouseId: string; warehouseName: string; status: PurchaseRequestStatus;
  note: string | null; requestedByName: string; approvedByName: string | null; approvedAt: string | null;
  receivedAt: string | null; rejectReason: string | null; createdAt: string; lines: RequestLine[];
}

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
export async function receiveStock(id: string, body: { qty: number; unitCostVnd?: number; supplier?: string; note?: string; warehouseId?: string }): Promise<InventoryItemDetail> {
  const { data } = await apiClient.post<InventoryItemDetail>(`/inventory/items/${id}/receive`, body);
  return data;
}
export async function issueStock(id: string, body: { qty: number; reason?: string; note?: string; warehouseId?: string }): Promise<InventoryItemDetail> {
  const { data } = await apiClient.post<InventoryItemDetail>(`/inventory/items/${id}/issue`, body);
  return data;
}
export async function adjustStock(id: string, body: { countedQty: number; note?: string; warehouseId?: string }): Promise<InventoryItemDetail> {
  const { data } = await apiClient.post<InventoryItemDetail>(`/inventory/items/${id}/adjust`, body);
  return data;
}
export async function transferStock(id: string, body: { fromWarehouseId: string; toWarehouseId: string; qty: number; note?: string }): Promise<InventoryItemDetail> {
  const { data } = await apiClient.post<InventoryItemDetail>(`/inventory/items/${id}/transfer`, body);
  return data;
}

// ── Kho ──
export async function fetchWarehouses(includeInactive = false): Promise<Warehouse[]> {
  const { data } = await apiClient.get<Warehouse[]>('/inventory/warehouses', { params: { includeInactive } });
  return data;
}
export async function createWarehouse(body: { name: string; branchId?: string }): Promise<Warehouse> {
  const { data } = await apiClient.post<Warehouse>('/inventory/warehouses', body);
  return data;
}

// ── Phiếu yêu cầu mua ──
export async function fetchRequests(status?: PurchaseRequestStatus): Promise<PurchaseRequest[]> {
  const { data } = await apiClient.get<PurchaseRequest[]>('/inventory/purchase-requests', { params: status ? { status } : {} });
  return data;
}
export async function createRequest(body: { warehouseId: string; note?: string; lines: { itemId: string; qty: number; estUnitCostVnd?: number }[] }): Promise<PurchaseRequest> {
  const { data } = await apiClient.post<PurchaseRequest>('/inventory/purchase-requests', body);
  return data;
}
export async function approveRequest(id: string): Promise<PurchaseRequest> {
  const { data } = await apiClient.post<PurchaseRequest>(`/inventory/purchase-requests/${id}/approve`);
  return data;
}
export async function rejectRequest(id: string, reason: string): Promise<PurchaseRequest> {
  const { data } = await apiClient.post<PurchaseRequest>(`/inventory/purchase-requests/${id}/reject`, { reason });
  return data;
}
export async function receiveRequest(id: string): Promise<PurchaseRequest> {
  const { data } = await apiClient.post<PurchaseRequest>(`/inventory/purchase-requests/${id}/receive`);
  return data;
}
export async function cancelRequest(id: string): Promise<PurchaseRequest> {
  const { data } = await apiClient.post<PurchaseRequest>(`/inventory/purchase-requests/${id}/cancel`);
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
