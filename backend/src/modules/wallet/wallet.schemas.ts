import { z } from 'zod';

const vndPos = z.coerce.number().int().min(1).max(1_000_000_000_000);
const vndNonNeg = z.coerce.number().int().min(0).max(1_000_000_000_000);

export const topupSchema = z.object({
  amountVnd: vndPos,
  bonusVnd: vndNonNeg.default(0),
  note: z.string().trim().max(200).optional(),
});
export const transferSchema = z.object({
  toPatientId: z.string().uuid('Mã khách nhận không hợp lệ'),
  amountVnd: vndPos,
});
export const lockSchema = z.object({ locked: z.boolean() });

export type TopupInput = z.infer<typeof topupSchema>;
export type TransferInput = z.infer<typeof transferSchema>;
export type LockInput = z.infer<typeof lockSchema>;
