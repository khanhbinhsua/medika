import { Router } from 'express';
import { z } from 'zod';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import type { Request, Response } from 'express';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import * as service from './security.service.js';

export const securityRouter: Router = Router();
securityRouter.use(authenticate);

function actor(req: Request): Actor { return { id: req.user!.sub, email: req.user!.email }; }
function meta(req: Request): RequestMeta { return { requestId: req.requestId, ipAddress: req.ip }; }
function noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

const addSchema = z.object({ value: z.string().trim().min(1).max(60), label: z.string().trim().max(120).optional() });
const enabledSchema = z.object({ enabled: z.boolean() });
const idParam = z.object({ id: z.string().uuid('Mã không hợp lệ') });

securityRouter.get('/ip-allowlist', authorize('branch:manage'), asyncHandler(async (req, res) => {
  noStore(res);
  res.json(await service.getConfig(req.ip ?? ''));
}));
securityRouter.post('/ip-allowlist', authorize('branch:manage'), asyncHandler(async (req, res) => {
  const { value, label } = addSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.addEntry(value, label, actor(req), meta(req)));
}));
securityRouter.delete('/ip-allowlist/:id', authorize('branch:manage'), asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  noStore(res);
  res.json(await service.deleteEntry(id, actor(req), meta(req)));
}));
securityRouter.put('/ip-restriction', authorize('branch:manage'), asyncHandler(async (req, res) => {
  const { enabled } = enabledSchema.parse(req.body);
  noStore(res);
  res.json(await service.setEnabled(enabled, actor(req), meta(req)));
}));
