import { z } from 'zod';

export const adjustPointsSchema = z.object({
  points: z.coerce.number().int().refine((v) => v !== 0, 'Số điểm phải khác 0'),
  note: z.string().trim().max(200).optional(),
});

export type AdjustPointsInput = z.infer<typeof adjustPointsSchema>;
