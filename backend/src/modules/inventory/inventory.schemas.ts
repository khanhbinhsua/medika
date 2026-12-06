import { z } from 'zod';

const vnd = z.coerce.number().int().min(0).max(1_000_000_000_000);
const qty = z.coerce.number().int().min(1).max(1_000_000);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải dạng YYYY-MM-DD');

export const createItemSchema = z.object({
  code: z.string().trim().min(2).max(40).optional(),
  name: z.string().trim().min(1).max(160),
  unit: z.string().trim().min(1).max(20).default('cái'),
  category: z.string().trim().max(60).optional(),
  costVnd: vnd.optional(),
  reorderLevel: z.coerce.number().int().min(0).max(1_000_000).optional(),
});

export const updateItemSchema = z.object({
  name: z.string().trim().min(1).max(160),
  unit: z.string().trim().min(1).max(20),
  category: z.string().trim().max(60).optional(),
  costVnd: vnd,
  reorderLevel: z.coerce.number().int().min(0).max(1_000_000),
  active: z.boolean(),
});

const uuid = z.string().uuid('Mã không hợp lệ');

export const receiveSchema = z.object({
  qty,
  unitCostVnd: vnd.optional(),
  supplier: z.string().trim().max(120).optional(),
  note: z.string().trim().max(200).optional(),
  warehouseId: uuid.optional(),
});

export const issueSchema = z.object({
  qty,
  reason: z.string().trim().max(120).optional(),
  note: z.string().trim().max(200).optional(),
  warehouseId: uuid.optional(),
});

export const adjustSchema = z.object({
  countedQty: z.coerce.number().int().min(0).max(10_000_000),
  note: z.string().trim().max(200).optional(),
  warehouseId: uuid.optional(),
});

export const transferSchema = z.object({
  fromWarehouseId: uuid,
  toWarehouseId: uuid,
  qty,
  note: z.string().trim().max(200).optional(),
});

export const reportSchema = z.object({ from: ymd, to: ymd });

export const warehouseSchema = z.object({
  name: z.string().trim().min(1).max(120),
  branchId: uuid.optional(),
});

export const createRequestSchema = z.object({
  warehouseId: uuid,
  note: z.string().trim().max(400).optional(),
  lines: z
    .array(
      z.object({
        itemId: uuid,
        qty,
        estUnitCostVnd: vnd.optional(),
      }),
    )
    .min(1, 'Cần ít nhất một dòng vật tư'),
});

export const rejectRequestSchema = z.object({
  reason: z.string().trim().min(1, 'Cần lý do từ chối').max(400),
});

export type CreateItemInput = z.infer<typeof createItemSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
export type ReceiveInput = z.infer<typeof receiveSchema>;
export type IssueInput = z.infer<typeof issueSchema>;
export type AdjustInput = z.infer<typeof adjustSchema>;
export type TransferInput = z.infer<typeof transferSchema>;
export type ReportQuery = z.infer<typeof reportSchema>;
export type WarehouseInput = z.infer<typeof warehouseSchema>;
export type CreateRequestInput = z.infer<typeof createRequestSchema>;
export type RejectRequestInput = z.infer<typeof rejectRequestSchema>;
