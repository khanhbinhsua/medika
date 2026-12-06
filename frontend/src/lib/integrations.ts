import { apiClient } from './api-client';

export const SYSTEM_VI: Record<string, string> = {
  his: 'HIS — Quản lý bệnh viện',
  lis: 'LIS — Xét nghiệm',
  pacs: 'PACS — Chẩn đoán hình ảnh',
  erp: 'ERP — Quản trị nguồn lực',
};
export const DIRECTION_VI: Record<string, string> = { out: 'Gửi đi', in: 'Nhận về', test: 'Thử kết nối' };
export const SYNC_STATUS_TONE: Record<string, 'ok' | 'danger' | 'neutral'> = { success: 'ok', failure: 'danger', skipped: 'neutral' };

export interface IntegrationSettings {
  system: string; enabled: boolean; baseUrl: string | null; hasKey: boolean; note: string | null; updatedAt: string | null;
}
export interface SyncLog {
  id: string; system: string; direction: string; eventType: string; status: string; message: string | null; createdAt: string;
}

export async function fetchIntegrations(): Promise<IntegrationSettings[]> {
  const { data } = await apiClient.get<IntegrationSettings[]>('/integrations');
  return data;
}
export async function saveIntegration(
  system: string,
  body: { enabled: boolean; baseUrl?: string | null; apiKey?: string; note?: string | null },
): Promise<IntegrationSettings[]> {
  const { data } = await apiClient.put<IntegrationSettings[]>(`/integrations/${system}`, body);
  return data;
}
export async function testIntegration(system: string): Promise<{ ok: boolean; message: string }> {
  const { data } = await apiClient.post<{ ok: boolean; message: string }>(`/integrations/${system}/test`);
  return data;
}
export async function fetchSyncLog(system?: string): Promise<SyncLog[]> {
  const { data } = await apiClient.get<SyncLog[]>('/integrations/sync-log', { params: system ? { system } : {} });
  return data;
}
