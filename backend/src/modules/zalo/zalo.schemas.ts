import { z } from 'zod';

export const replySchema = z.object({ text: z.string().trim().min(1).max(2000) });
export const linkSchema = z.object({ patientId: z.string().uuid().nullable() });
export const simulateSchema = z.object({
  oaUserId: z.string().trim().min(1).max(100),
  displayName: z.string().trim().max(120).optional(),
  text: z.string().trim().min(1).max(2000),
});

export type ReplyInput = z.infer<typeof replySchema>;
export type LinkInput = z.infer<typeof linkSchema>;
export type SimulateInput = z.infer<typeof simulateSchema>;
