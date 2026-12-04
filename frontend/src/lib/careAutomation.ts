import { apiClient } from './api-client';

export type CareTrigger = 'birthday' | 'recall' | 'dormant' | 'post_treatment';
export type CareRuleKind = 'marketing' | 'treatment_next' | 'custom';

export interface CareRule {
  id: string;
  code: string;
  name: string;
  trigger: CareTrigger;
  offsetDays: number;
  cooldownDays: number;
  kind: CareRuleKind;
  message: string;
  segmentId: string | null;
  requireConsent: boolean;
  enabled: boolean;
  lastRunAt: string | null;
  createdAt: string;
  sent30d?: number;
}

export interface RuleRunResult {
  ruleId: string;
  ruleName: string;
  matched: number;
  eligible: number;
  sent: number;
  failed: number;
  skippedConsent: number;
  skippedCooldown: number;
}

export interface RuleActivityRow {
  patientId: string;
  mrn: string;
  status: string;
  sentAt: string;
}

export const TRIGGER_VI: Record<CareTrigger, string> = {
  birthday: 'Sinh nhật',
  recall: 'Nhắc tái khám',
  dormant: 'Khách ngủ đông',
  post_treatment: 'Hậu điều trị',
};

export const TRIGGER_HINT: Record<CareTrigger, string> = {
  birthday: 'Gửi đúng ngày sinh của khách.',
  recall: 'Khách có lần khám gần nhất đã cách đây ≥ số ngày, chưa đặt lịch mới.',
  dormant: 'Khách từng khám nhưng không quay lại trong ≥ số ngày (win-back).',
  post_treatment: 'Khách có phác đồ hoàn thành cách đây ≥ số ngày.',
};

export const KIND_VI: Record<CareRuleKind, string> = {
  marketing: 'Marketing',
  treatment_next: 'Chăm sóc điều trị',
  custom: 'Tuỳ chỉnh',
};

export interface CreateRuleInput {
  name: string;
  trigger: CareTrigger;
  offsetDays?: number;
  cooldownDays?: number;
  kind?: CareRuleKind;
  message: string;
  segmentId?: string | null;
  requireConsent?: boolean;
  enabled?: boolean;
}

export type UpdateRuleInput = Partial<Omit<CreateRuleInput, 'trigger'>>;

export async function listRules(): Promise<CareRule[]> {
  const { data } = await apiClient.get<CareRule[]>('/care-automation/rules');
  return data;
}
export async function createRule(input: CreateRuleInput): Promise<CareRule> {
  const { data } = await apiClient.post<CareRule>('/care-automation/rules', input);
  return data;
}
export async function updateRule(id: string, input: UpdateRuleInput): Promise<CareRule> {
  const { data } = await apiClient.patch<CareRule>(`/care-automation/rules/${id}`, input);
  return data;
}
export async function deleteRule(id: string): Promise<void> {
  await apiClient.delete(`/care-automation/rules/${id}`);
}
export async function ruleActivity(id: string): Promise<RuleActivityRow[]> {
  const { data } = await apiClient.get<RuleActivityRow[]>(`/care-automation/rules/${id}/activity`);
  return data;
}
export async function runAutomation(ruleId?: string): Promise<RuleRunResult[]> {
  const { data } = await apiClient.post<RuleRunResult[]>('/care-automation/run', ruleId ? { ruleId } : {});
  return data;
}
