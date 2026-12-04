import { apiClient } from './api-client';

export const OUTCOME_VI: Record<string, string> = {
  answered: 'Đã nghe', no_answer: 'Không nghe', busy: 'Máy bận', refused: 'Từ chối',
  callback: 'Hẹn gọi lại', converted: 'Đã chốt', wrong_number: 'Sai số',
};
export const TASK_STATUS_VI: Record<string, string> = { pending: 'Chờ gọi', in_progress: 'Đang xử lý', done: 'Xong' };
export const OUTCOMES = ['answered', 'no_answer', 'busy', 'callback', 'refused', 'converted', 'wrong_number'] as const;

export interface Staff { id: string; fullName: string; role: string }
export interface Campaign { id: string; code: string; name: string; description: string | null; status: string; total: number; done: number; converted: number; createdAt: string }
export interface TelesaleTask {
  id: string; campaignId: string | null; campaignName: string | null; patientId: string; patientMrn: string;
  assignedTo: string | null; assigneeName: string | null; status: string; outcome: string | null;
  converted: boolean; callbackAt: string | null; note: string | null; createdAt: string;
}
export interface TelesaleCall { id: string; outcome: string; note: string | null; callbackAt: string | null; calledByName: string | null; calledAt: string }
export interface TaskDetail extends TelesaleTask { calls: TelesaleCall[] }

export async function fetchTelesaleStaff(): Promise<Staff[]> {
  const { data } = await apiClient.get<Staff[]>('/telesale/staff');
  return data;
}
export async function fetchCampaigns(): Promise<Campaign[]> {
  const { data } = await apiClient.get<Campaign[]>('/telesale/campaigns');
  return data;
}
export async function createCampaign(body: { name: string; description?: string }): Promise<Campaign> {
  const { data } = await apiClient.post<Campaign>('/telesale/campaigns', body);
  return data;
}
export async function setCampaignStatus(id: string, status: 'active' | 'closed'): Promise<Campaign> {
  const { data } = await apiClient.patch<Campaign>(`/telesale/campaigns/${id}`, { status });
  return data;
}
export async function fetchTasks(params: { campaignId?: string; mine?: boolean; status?: string; due?: boolean } = {}): Promise<TelesaleTask[]> {
  const { data } = await apiClient.get<TelesaleTask[]>('/telesale/tasks', { params });
  return data;
}
export async function addTask(body: { campaignId?: string; patientId: string; assignedTo?: string; note?: string }): Promise<TelesaleTask> {
  const { data } = await apiClient.post<TelesaleTask>('/telesale/tasks', body);
  return data;
}
export async function fetchTask(id: string): Promise<TaskDetail> {
  const { data } = await apiClient.get<TaskDetail>(`/telesale/tasks/${id}`);
  return data;
}
export async function updateTask(id: string, body: { assignedTo?: string | null; status?: string; note?: string }): Promise<TelesaleTask> {
  const { data } = await apiClient.patch<TelesaleTask>(`/telesale/tasks/${id}`, body);
  return data;
}
export async function logCall(id: string, body: { outcome: string; note?: string; callbackAt?: string }): Promise<TaskDetail> {
  const { data } = await apiClient.post<TaskDetail>(`/telesale/tasks/${id}/calls`, body);
  return data;
}
