import { apiClient } from './api-client';

export interface SmsSettings {
  enabled: boolean;
  provider: 'esms';
  brandname: string | null;
  hasCredentials: boolean;
  updatedAt: string | null;
}

export interface SmsSendResult {
  ok: boolean;
  providerMessageId?: string;
  error?: string;
}

export async function fetchSmsSettings(): Promise<SmsSettings> {
  const { data } = await apiClient.get<SmsSettings>('/sms/settings');
  return data;
}

export async function saveSmsSettings(input: {
  enabled: boolean;
  brandname?: string;
  apiKey?: string;
  secretKey?: string;
}): Promise<SmsSettings> {
  const { data } = await apiClient.put<SmsSettings>('/sms/settings', input);
  return data;
}

export async function testSmsSend(phone: string, content?: string): Promise<SmsSendResult> {
  const { data } = await apiClient.post<SmsSendResult>('/sms/test', { phone, ...(content ? { content } : {}) });
  return data;
}
