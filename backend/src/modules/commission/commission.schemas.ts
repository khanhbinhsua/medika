import { z } from 'zod';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải dạng YYYY-MM-DD');

export const setRatesSchema = z.object({
  rates: z.array(z.object({
    userId: z.string().uuid(),
    ratePct: z.coerce.number().min(0).max(100),
    method: z.enum(['revenue', 'per_case', 'revenue_first']).optional(),
    perCaseVnd: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  })).min(1).max(500),
});

export const listEntriesSchema = z.object({
  from: ymd.optional(),
  to: ymd.optional(),
  status: z.enum(['pending', 'paid']).optional(),
});

export const reportSchema = z.object({ from: ymd, to: ymd });

export const settingsSchema = z.object({ referralRatePct: z.coerce.number().min(0).max(100) });

export const referrerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(30).optional(),
  note: z.string().trim().max(200).optional(),
  active: z.boolean().optional(),
});

export const setReferrerSchema = z
  .object({
    kind: z.enum(['patient', 'external']),
    referrerPatientId: z.string().uuid().optional(),
    referrerId: z.string().uuid().optional(),
  })
  .refine((v) => (v.kind === 'patient' ? !!v.referrerPatientId : !!v.referrerId), {
    message: 'Chọn khách giới thiệu hoặc CTV tương ứng với loại',
  });

export type SetRatesInput = z.infer<typeof setRatesSchema>;
export type ListEntriesQuery = z.infer<typeof listEntriesSchema>;
export type ReportQuery = z.infer<typeof reportSchema>;
export type SettingsInput = z.infer<typeof settingsSchema>;
export type ReferrerInput = z.infer<typeof referrerSchema>;
export type SetReferrerInput = z.infer<typeof setReferrerSchema>;
