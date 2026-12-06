import { z } from 'zod';

export const replySchema = z.object({ text: z.string().trim().min(1).max(2000) });
export const linkSchema = z.object({ patientId: z.string().uuid().nullable() });
export const simulateSchema = z.object({
  oaUserId: z.string().trim().min(1).max(100),
  displayName: z.string().trim().max(120).optional(),
  text: z.string().trim().min(1).max(2000),
});

export const saveOaSettingsSchema = z.object({
  enabled: z.boolean(),
  sendEndpoint: z.string().trim().url('Endpoint phải là URL hợp lệ').max(500).nullable().optional(),
  accessToken: z.string().trim().min(1).max(2000).optional(),
  webhookSecret: z.string().trim().max(500).nullable().optional(),
});
export const testOaSchema = z.object({
  oaUserId: z.string().trim().min(1).max(100),
  text: z.string().trim().min(1).max(2000),
});

export type ReplyInput = z.infer<typeof replySchema>;
export type LinkInput = z.infer<typeof linkSchema>;
export type SimulateInput = z.infer<typeof simulateSchema>;
export type SaveOaSettingsInput = z.infer<typeof saveOaSettingsSchema>;
export type TestOaInput = z.infer<typeof testOaSchema>;
