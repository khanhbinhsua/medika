import { z } from 'zod';

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải dạng YYYY-MM-DD');

export const supplierSchema = z.object({
  name: z.string().trim().min(1, 'Cần tên nhà cung cấp').max(200),
  phone: z.string().trim().max(30).optional(),
  note: z.string().trim().max(1000).optional(),
  active: z.boolean().optional(),
});
export type SupplierInput = z.infer<typeof supplierSchema>;

export const invoiceSchema = z.object({
  supplierId: z.string().uuid('Nhà cung cấp không hợp lệ'),
  description: z.string().trim().min(1, 'Cần nội dung khoản phải trả').max(500),
  amountVnd: z.number().int().positive('Số tiền phải lớn hơn 0'),
  invoiceDate: dateStr.optional(),
  dueDate: dateStr.optional(),
});
export type InvoiceInput = z.infer<typeof invoiceSchema>;

export const paySchema = z.object({
  amountVnd: z.number().int().positive('Số tiền phải lớn hơn 0'),
  note: z.string().trim().max(500).optional(),
  entryDate: dateStr.optional(),
});
export type PayInput = z.infer<typeof paySchema>;

export const cashEntrySchema = z.object({
  direction: z.enum(['in', 'out']),
  amountVnd: z.number().int().positive('Số tiền phải lớn hơn 0'),
  category: z.string().trim().min(1, 'Cần loại thu/chi').max(100),
  note: z.string().trim().max(500).optional(),
  entryDate: dateStr.optional(),
});
export type CashEntryInput = z.infer<typeof cashEntrySchema>;

export const cashQuerySchema = z.object({
  from: dateStr.optional(),
  to: dateStr.optional(),
});
export type CashQuery = z.infer<typeof cashQuerySchema>;

export const periodSchema = z.object({
  period: z.string().regex(/^\d{4}-\d{2}$/, 'Kỳ phải dạng YYYY-MM'),
});
export type PeriodInput = z.infer<typeof periodSchema>;
