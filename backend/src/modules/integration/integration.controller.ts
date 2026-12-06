import type { Request, Response } from 'express';
import * as service from './integration.service.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { systemParamSchema, saveIntegrationSchema, listSyncLogSchema } from './integration.schemas.js';

function actor(req: Request): Actor { return { id: req.user!.sub, email: req.user!.email }; }
function meta(req: Request): RequestMeta { return { requestId: req.requestId, ipAddress: req.ip }; }
function noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

export async function list(_req: Request, res: Response) {
  noStore(res);
  res.json(await service.listSettings());
}
export async function save(req: Request, res: Response) {
  const { system } = systemParamSchema.parse(req.params);
  const input = saveIntegrationSchema.parse(req.body);
  noStore(res);
  res.json(await service.saveSettings(system, input, actor(req), meta(req)));
}
export async function test(req: Request, res: Response) {
  const { system } = systemParamSchema.parse(req.params);
  noStore(res);
  res.json(await service.testConnection(system, actor(req), meta(req)));
}
export async function syncLog(req: Request, res: Response) {
  const q = listSyncLogSchema.parse(req.query);
  noStore(res);
  res.json(await service.listSyncLog(q));
}
