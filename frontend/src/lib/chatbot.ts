import { apiClient } from './api-client';

export interface ChatbotSettings {
  enabled: boolean; replyUnmatched: boolean; fallbackMessage: string | null;
  aiEnabled: boolean; aiSystemPrompt: string | null; aiModel: string | null;
  hasAiKey: boolean; aiConfigured: boolean; updatedAt: string | null;
}
export interface Faq { id: string; label: string; keywords: string; answer: string; active: boolean; sort: number }

export async function fetchChatbotSettings(): Promise<ChatbotSettings> {
  const { data } = await apiClient.get<ChatbotSettings>('/chatbot/settings');
  return data;
}
export async function saveChatbotSettings(body: {
  enabled: boolean; replyUnmatched: boolean; fallbackMessage?: string | null;
  aiEnabled?: boolean; aiSystemPrompt?: string | null; aiApiKey?: string; aiModel?: string | null;
}): Promise<ChatbotSettings> {
  const { data } = await apiClient.put<ChatbotSettings>('/chatbot/settings', body);
  return data;
}
export interface ChatbotPreview { reply: string | null; source: 'faq' | 'ai' | 'fallback' | 'none' }
export const SOURCE_VI: Record<string, string> = { faq: 'Khớp FAQ', ai: 'AI (Claude)', fallback: 'Câu mặc định', none: 'Không trả lời' };
export async function testChatbot(text: string): Promise<ChatbotPreview> {
  const { data } = await apiClient.post<ChatbotPreview>('/chatbot/test', { text });
  return data;
}

export async function fetchFaqs(): Promise<Faq[]> {
  const { data } = await apiClient.get<Faq[]>('/chatbot/faqs');
  return data;
}
export async function createFaq(body: { label: string; keywords: string; answer: string; active?: boolean; sort?: number }): Promise<Faq[]> {
  const { data } = await apiClient.post<Faq[]>('/chatbot/faqs', body);
  return data;
}
export async function updateFaq(id: string, body: Partial<{ label: string; keywords: string; answer: string; active: boolean; sort: number }>): Promise<Faq[]> {
  const { data } = await apiClient.patch<Faq[]>(`/chatbot/faqs/${id}`, body);
  return data;
}
export async function deleteFaq(id: string): Promise<void> {
  await apiClient.delete(`/chatbot/faqs/${id}`);
}
