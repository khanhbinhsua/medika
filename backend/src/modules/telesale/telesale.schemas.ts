import { z } from 'zod';

export const createCampaignSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(500).optional(),
});
export const campaignStatusSchema = z.object({ status: z.enum(['active', 'closed']) });

export const addTaskSchema = z.object({
  campaignId: z.string().uuid().optional(),
  patientId: z.string().uuid(),
  assignedTo: z.string().uuid().optional(),
  note: z.string().trim().max(500).optional(),
});

export const updateTaskSchema = z.object({
  assignedTo: z.string().uuid().nullable().optional(),
  status: z.enum(['pending', 'in_progress', 'done']).optional(),
  note: z.string().trim().max(500).optional(),
});

export const logCallSchema = z.object({
  outcome: z.enum(['answered', 'no_answer', 'busy', 'refused', 'callback', 'converted', 'wrong_number']),
  note: z.string().trim().max(500).optional(),
  callbackAt: z.string().datetime({ offset: true }).optional(),
});

export const listTasksSchema = z.object({
  campaignId: z.string().uuid().optional(),
  assignedTo: z.string().uuid().optional(),
  mine: z.coerce.boolean().optional(),
  status: z.enum(['pending', 'in_progress', 'done']).optional(),
  due: z.coerce.boolean().optional(),
});

export type CreateCampaignInput = z.infer<typeof createCampaignSchema>;
export type AddTaskInput = z.infer<typeof addTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type LogCallInput = z.infer<typeof logCallSchema>;
export type ListTasksQuery = z.infer<typeof listTasksSchema>;
