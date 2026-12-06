import { z } from 'zod';

export const listThreadsSchema = z.object({
  channel: z.enum(['facebook', 'call']).optional(),
});

export const replySchema = z.object({
  text: z.string().trim().min(1, 'Nội dung không được rỗng').max(2000),
});

export const noteSchema = z.object({
  text: z.string().trim().min(1, 'Nội dung không được rỗng').max(2000),
});

export const linkSchema = z.object({
  patientId: z.string().uuid().nullable(),
});

export const logCallSchema = z.object({
  phone: z.string().trim().min(3).max(32),
  displayName: z.string().trim().max(120).optional(),
  direction: z.enum(['in', 'out']),
  seconds: z.coerce.number().int().min(0).max(86_400).optional(),
  recordingUrl: z.string().url().max(1000).optional(),
  note: z.string().trim().max(2000).optional(),
});

export const simulateFbSchema = z.object({
  psid: z.string().trim().min(1).max(120),
  displayName: z.string().trim().max(120).optional(),
  text: z.string().trim().min(1).max(2000),
});

export const saveInboxSettingsSchema = z.object({
  fbEnabled: z.boolean(),
  fbSendEndpoint: z.string().trim().url('Endpoint phải là URL hợp lệ').max(500).nullable().optional(),
  fbPageToken: z.string().trim().min(1).max(2000).optional(),
  fbVerifyToken: z.string().trim().max(200).nullable().optional(),
  fbWebhookSecret: z.string().trim().max(500).nullable().optional(),
  callWebhookSecret: z.string().trim().max(500).nullable().optional(),
});
export const testFbSchema = z.object({
  psid: z.string().trim().min(1).max(120),
  text: z.string().trim().min(1).max(2000),
});

export type ListThreadsQuery = z.infer<typeof listThreadsSchema>;
export type SaveInboxSettingsInput = z.infer<typeof saveInboxSettingsSchema>;
export type TestFbInput = z.infer<typeof testFbSchema>;
export type ReplyInput = z.infer<typeof replySchema>;
export type NoteInput = z.infer<typeof noteSchema>;
export type LinkInput = z.infer<typeof linkSchema>;
export type LogCallInput = z.infer<typeof logCallSchema>;
export type SimulateFbInput = z.infer<typeof simulateFbSchema>;
