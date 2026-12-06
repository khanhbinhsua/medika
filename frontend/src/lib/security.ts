import { apiClient } from './api-client';

export interface IpEntry { id: string; value: string; label: string | null; createdAt: string }
export interface IpConfig {
  enabled: boolean;
  yourIp: string;
  yourIpAllowed: boolean;
  entries: IpEntry[];
}

export async function fetchIpConfig(): Promise<IpConfig> {
  const { data } = await apiClient.get<IpConfig>('/security/ip-allowlist');
  return data;
}
export async function addIpEntry(value: string, label?: string): Promise<IpConfig> {
  const { data } = await apiClient.post<IpConfig>('/security/ip-allowlist', { value, ...(label ? { label } : {}) });
  return data;
}
export async function deleteIpEntry(id: string): Promise<IpConfig> {
  const { data } = await apiClient.delete<IpConfig>(`/security/ip-allowlist/${id}`);
  return data;
}
export async function setIpRestriction(enabled: boolean): Promise<IpConfig> {
  const { data } = await apiClient.put<IpConfig>('/security/ip-restriction', { enabled });
  return data;
}
