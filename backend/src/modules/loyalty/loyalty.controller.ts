import type { Request, Response } from 'express';
import { z } from 'zod';
import * as service from './loyalty.service.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { adjustPointsSchema } from './loyalty.schemas.js';

const patientParam = z.object({ patientId: z.string().uuid('Mã bệnh nhân không hợp lệ') });
function actor(req: Request): Actor { return { id: req.user!.sub, email: req.user!.email }; }
function meta(req: Request): RequestMeta { return { requestId: req.requestId, ipAddress: req.ip }; }
function noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

export async function getAccount(req: Request, res: Response) {
  const { patientId } = patientParam.parse(req.params);
  noStore(res);
  res.json(await service.getAccount(patientId));
}
export async function adjust(req: Request, res: Response) {
  const { patientId } = patientParam.parse(req.params);
  const input = adjustPointsSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.adjustPoints(patientId, input.points, input.note ?? null, actor(req), meta(req)));
}
