import { apiClient } from './api-client';

export interface ZaloConversation {
  id: string; oaUserId: string; displayName: string | null; patientId: string | null; patientMrn: string | null;
  status: string; unread: number; lastMessageAt: string;
}
export interface ZaloMessage { id: string; direction: string; content: string; sentByName: string | null; createdAt: string }
export interface ZaloConversationDetail extends ZaloConversation { messages: ZaloMessage[] }

export async function fetchConversations(): Promise<ZaloConversation[]> {
  const { data } = await apiClient.get<ZaloConversation[]>('/zalo/conversations');
  return data;
}
export async function fetchConversation(id: string): Promise<ZaloConversationDetail> {
  const { data } = await apiClient.get<ZaloConversationDetail>(`/zalo/conversations/${id}`);
  return data;
}
export async function replyConversation(id: string, text: string): Promise<ZaloConversationDetail> {
  const { data } = await apiClient.post<ZaloConversationDetail>(`/zalo/conversations/${id}/reply`, { text });
  return data;
}
export async function markConversationRead(id: string): Promise<void> {
  await apiClient.post(`/zalo/conversations/${id}/read`);
}
export async function linkConversationPatient(id: string, patientId: string | null): Promise<ZaloConversationDetail> {
  const { data } = await apiClient.put<ZaloConversationDetail>(`/zalo/conversations/${id}/link`, { patientId });
  return data;
}
export async function simulateInbound(body: { oaUserId: string; displayName?: string; text: string }): Promise<ZaloConversationDetail> {
  const { data } = await apiClient.post<ZaloConversationDetail>('/zalo/simulate-inbound', body);
  return data;
}
