import { apiClient } from './api-client';

export const CHANNEL_VI: Record<string, string> = { facebook: 'Facebook', call: 'Tổng đài' };
export const CHANNEL_TONE: Record<string, 'neutral' | 'ok' | 'warn' | 'danger'> = { facebook: 'ok', call: 'warn' };

export interface InboxThread {
  id: string; channel: string; externalId: string; displayName: string | null;
  patientId: string | null; patientMrn: string | null; status: string; unread: number; lastMessageAt: string;
}
export interface InboxMessage {
  id: string; direction: string; kind: string; content: string;
  callSeconds: number | null; recordingUrl: string | null; sentByName: string | null; createdAt: string;
}
export interface InboxThreadDetail extends InboxThread { messages: InboxMessage[] }

export async function fetchThreads(channel?: string): Promise<InboxThread[]> {
  const { data } = await apiClient.get<InboxThread[]>('/inbox/threads', { params: channel ? { channel } : {} });
  return data;
}
export async function fetchThread(id: string): Promise<InboxThreadDetail> {
  const { data } = await apiClient.get<InboxThreadDetail>(`/inbox/threads/${id}`);
  return data;
}
export async function replyThread(id: string, text: string): Promise<InboxThreadDetail> {
  const { data } = await apiClient.post<InboxThreadDetail>(`/inbox/threads/${id}/reply`, { text });
  return data;
}
export async function noteThread(id: string, text: string): Promise<InboxThreadDetail> {
  const { data } = await apiClient.post<InboxThreadDetail>(`/inbox/threads/${id}/note`, { text });
  return data;
}
export async function markThreadRead(id: string): Promise<void> {
  await apiClient.post(`/inbox/threads/${id}/read`);
}
export async function linkThreadPatient(id: string, patientId: string | null): Promise<InboxThreadDetail> {
  const { data } = await apiClient.put<InboxThreadDetail>(`/inbox/threads/${id}/link`, { patientId });
  return data;
}
export async function logCall(body: {
  phone: string; displayName?: string; direction: 'in' | 'out'; seconds?: number; recordingUrl?: string; note?: string;
}): Promise<InboxThreadDetail> {
  const { data } = await apiClient.post<InboxThreadDetail>('/inbox/calls', body);
  return data;
}
export async function simulateFbInbound(body: { psid: string; displayName?: string; text: string }): Promise<InboxThreadDetail> {
  const { data } = await apiClient.post<InboxThreadDetail>('/inbox/simulate-inbound', body);
  return data;
}
