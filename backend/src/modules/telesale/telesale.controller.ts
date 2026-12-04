import type { Request, Response } from 'express';
import { z } from 'zod';
import * as service from './telesale.service.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { createCampaignSchema, campaignStatusSchema, addTaskSchema, updateTaskSchema, logCallSchema, listTasksSchema } from './telesale.schemas.js';

const idParam = z.object({ id: z.string().uuid('Mã không hợp lệ') });
function actor(req: Request): Actor { return { id: req.user!.sub, email: req.user!.email }; }
function meta(req: Request): RequestMeta { return { requestId: req.requestId, ipAddress: req.ip }; }
function noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

export async function staff(_req: Request, res: Response) {
  noStore(res);
  res.json(await service.listStaff());
}
export async function listCampaigns(_req: Request, res: Response) {
  noStore(res);
  res.json(await service.listCampaigns());
}
export async function createCampaign(req: Request, res: Response) {
  const input = createCampaignSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.createCampaign(input, actor(req), meta(req)));
}
export async function setCampaignStatus(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const { status } = campaignStatusSchema.parse(req.body);
  noStore(res);
  res.json(await service.setCampaignStatus(id, status, actor(req), meta(req)));
}
export async function listTasks(req: Request, res: Response) {
  const q = listTasksSchema.parse(req.query);
  if (q.mine) q.assignedTo = req.user!.sub;
  noStore(res);
  res.json(await service.listTasks(q));
}
export async function addTask(req: Request, res: Response) {
  const input = addTaskSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.addTask(input, actor(req), meta(req)));
}
export async function getTask(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  noStore(res);
  res.json(await service.getTask(id));
}
export async function updateTask(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = updateTaskSchema.parse(req.body);
  noStore(res);
  res.json(await service.updateTask(id, input, actor(req), meta(req)));
}
export async function logCall(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = logCallSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.logCall(id, input, actor(req), meta(req)));
}
