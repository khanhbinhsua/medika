import { z } from 'zod';

export const triggerEnum = z.enum(['birthday', 'recall', 'dormant', 'post_treatment']);
export const kindEnum = z.enum(['marketing', 'treatment_next', 'custom']);

export const createRuleSchema = z.object({
  name: z.string().trim().min(1, 'Thiếu tên luật').max(120),
  trigger: triggerEnum,
  offsetDays: z.number().int().min(0).max(3650).optional(),
  cooldownDays: z.number().int().min(1).max(3650).optional(),
  kind: kindEnum.optional(),
  message: z.string().trim().min(1, 'Thiếu nội dung').max(2000),
  segmentId: z.string().uuid('Mã nhóm không hợp lệ').nullable().optional(),
  requireConsent: z.boolean().optional(),
  enabled: z.boolean().optional(),
});

export const updateRuleSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    offsetDays: z.number().int().min(0).max(3650).optional(),
    cooldownDays: z.number().int().min(1).max(3650).optional(),
    kind: kindEnum.optional(),
    message: z.string().trim().min(1).max(2000).optional(),
    segmentId: z.string().uuid('Mã nhóm không hợp lệ').nullable().optional(),
    requireConsent: z.boolean().optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Không có gì để cập nhật' });

export const runSchema = z.object({
  ruleId: z.string().uuid('Mã luật không hợp lệ').optional(),
});
