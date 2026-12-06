import { z } from 'zod';

export const SYSTEMS = ['his', 'lis', 'pacs', 'erp'] as const;

export const systemParamSchema = z.object({
  system: z.enum(SYSTEMS),
});

export const saveIntegrationSchema = z.object({
  enabled: z.boolean(),
  baseUrl: z.string().trim().url('Endpoint phải là URL hợp lệ').max(500).nullable().optional(),
  apiKey: z.string().trim().min(1).max(500).optional(),
  note: z.string().trim().max(1000).nullable().optional(),
});

export const listSyncLogSchema = z.object({
  system: z.enum(SYSTEMS).optional(),
});

export type SaveIntegrationInput = z.infer<typeof saveIntegrationSchema>;
export type ListSyncLogQuery = z.infer<typeof listSyncLogSchema>;
