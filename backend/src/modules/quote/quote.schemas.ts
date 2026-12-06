import { z } from 'zod';

const vnd = z.coerce.number().int('Số tiền phải là số nguyên (VND)').min(0).max(1_000_000_000_000);
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không hợp lệ (YYYY-MM-DD)');

export const createQuoteSchema = z.object({
  patientId: z.string().uuid('Mã bệnh nhân không hợp lệ'),
  note: z.string().trim().max(500).optional(),
  validUntil: dateStr.optional(),
  staffId: z.string().uuid().optional(),
});

export const addLineSchema = z
  .object({
    serviceId: z.string().uuid().optional(),
    packageId: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(200).optional(),
    unitPriceVnd: vnd.optional(),
    qty: z.coerce.number().int().min(1).max(999).default(1),
    discountVnd: vnd.default(0),
  })
  .refine((v) => v.serviceId || v.packageId || (v.name && v.unitPriceVnd !== undefined), {
    message: 'Cần chọn dịch vụ/gói hoặc nhập tên + đơn giá',
  });

export const updateQuoteSchema = z.object({
  note: z.string().trim().max(500).nullable().optional(),
  validUntil: dateStr.nullable().optional(),
  staffId: z.string().uuid().nullable().optional(),
});

export const setStatusSchema = z.object({
  status: z.enum(['draft', 'sent', 'accepted', 'rejected']),
});

export const listQuotesSchema = z.object({
  status: z.enum(['draft', 'sent', 'accepted', 'rejected', 'converted']).optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

export type CreateQuoteInput = z.infer<typeof createQuoteSchema>;
export type AddLineInput = z.infer<typeof addLineSchema>;
export type UpdateQuoteInput = z.infer<typeof updateQuoteSchema>;
export type SetStatusInput = z.infer<typeof setStatusSchema>;
export type ListQuotesQuery = z.infer<typeof listQuotesSchema>;
