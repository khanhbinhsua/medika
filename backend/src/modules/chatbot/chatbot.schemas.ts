import { z } from 'zod';

export const saveSettingsSchema = z.object({
  enabled: z.boolean(),
  replyUnmatched: z.boolean(),
  fallbackMessage: z.string().trim().max(2000).nullable().optional(),
  aiEnabled: z.boolean().optional(),
  aiSystemPrompt: z.string().trim().max(4000).nullable().optional(),
  aiApiKey: z.string().trim().min(10).max(500).optional(),
  aiModel: z.string().trim().max(100).nullable().optional(),
});

export const createFaqSchema = z.object({
  label: z.string().trim().min(1).max(200),
  keywords: z.string().trim().min(1).max(500),
  answer: z.string().trim().min(1).max(2000),
  active: z.boolean().optional(),
  sort: z.coerce.number().int().min(0).max(9999).optional(),
});

export const updateFaqSchema = createFaqSchema.partial().refine(
  (v) => Object.keys(v).length > 0,
  'Cần ít nhất một trường để cập nhật',
);

export const testReplySchema = z.object({
  text: z.string().trim().min(1).max(2000),
});

export type SaveSettingsInput = z.infer<typeof saveSettingsSchema>;
export type TestReplyInput = z.infer<typeof testReplySchema>;
export type CreateFaqInput = z.infer<typeof createFaqSchema>;
export type UpdateFaqInput = z.infer<typeof updateFaqSchema>;
