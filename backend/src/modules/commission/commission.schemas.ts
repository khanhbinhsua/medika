import { z } from 'zod';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải dạng YYYY-MM-DD');

export const setRatesSchema = z.object({
  rates: z.array(z.object({
    userId: z.string().uuid(),
    ratePct: z.coerce.number().min(0).max(100),
  })).min(1).max(500),
});

export const listEntriesSchema = z.object({
  from: ymd.optional(),
  to: ymd.optional(),
  status: z.enum(['pending', 'paid']).optional(),
});

export const reportSchema = z.object({ from: ymd, to: ymd });

export type SetRatesInput = z.infer<typeof setRatesSchema>;
export type ListEntriesQuery = z.infer<typeof listEntriesSchema>;
export type ReportQuery = z.infer<typeof reportSchema>;
