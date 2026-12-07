import { apiClient } from './api-client';

export interface BotReply {
  reply: string | null;
  source: string;
}

/** Hỏi bot từ trang công khai (không đăng nhập). */
export async function askBot(text: string): Promise<BotReply> {
  const { data } = await apiClient.post<BotReply>('/public/chatbot/ask', { text });
  return data;
}
