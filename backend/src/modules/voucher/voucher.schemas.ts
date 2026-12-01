import { z } from 'zod';

const vnd = z.coerce.number().int().min(0).max(1_000_000_000_000);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải dạng YYYY-MM-DD');

export const createVoucherSchema = z
  .object({
    code: z.string().trim().min(2).max(40).optional(),
    campaign: z.string().trim().max(100).optional(),
    discountType: z.enum(['percent', 'fixed']),
    percent: z.coerce.number().int().min(1).max(100).optional(),
    amountVnd: vnd.optional(),
    maxDiscountVnd: vnd.optional(),
    minOrderVnd: vnd.default(0),
    validFrom: ymd.optional(),
    validTo: ymd.optional(),
    usageLimit: z.coerce.number().int().min(1).optional(),
    perPatientLimit: z.coerce.number().int().min(1).optional(),
  })
  .refine((v) => (v.discountType === 'percent' ? v.percent !== undefined : v.amountVnd !== undefined), {
    message: 'Chọn % thì cần nhập phần trăm; chọn số tiền thì cần nhập số tiền giảm',
  });

export const updateVoucherSchema = z.object({ active: z.boolean() });

export type CreateVoucherInput = z.infer<typeof createVoucherSchema>;
export type UpdateVoucherInput = z.infer<typeof updateVoucherSchema>;
