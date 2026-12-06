import { Router } from 'express';
import { z } from 'zod';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import type { Request, Response } from 'express';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import * as service from './sms.service.js';

export const smsRouter: Router = Router();
smsRouter.use(authenticate);

function actor(req: Request): Actor { return { id: req.user!.sub, email: req.user!.email }; }
function meta(req: Request): RequestMeta { return { requestId: req.requestId, ipAddress: req.ip }; }
function noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

const saveSchema = z.object({
  enabled: z.boolean(),
  brandname: z.string().trim().max(60).optional(),
  apiKey: z.string().trim().max(200).optional(),
  secretKey: z.string().trim().max(200).optional(),
});
const testSchema = z.object({
  phone: z.string().trim().min(8).max(20),
  content: z.string().trim().min(1).max(300).optional(),
});

smsRouter.get('/settings', authorize('notification:manage'), asyncHandler(async (_req, res) => {
  noStore(res);
  res.json(await service.getSmsSettings());
}));
smsRouter.put('/settings', authorize('notification:manage'), asyncHandler(async (req, res) => {
  const input = saveSchema.parse(req.body);
  noStore(res);
  res.json(await service.saveSmsSettings(input, actor(req), meta(req)));
}));
smsRouter.post('/test', authorize('notification:manage'), asyncHandler(async (req, res) => {
  const { phone, content } = testSchema.parse(req.body);
  noStore(res);
  res.json(await service.testSend(phone, content ?? 'Tin thử từ hệ thống CRM — cổng SMS đã hoạt động.', actor(req), meta(req)));
}));
