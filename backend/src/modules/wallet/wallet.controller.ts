import type { Request, Response } from 'express';
import { z } from 'zod';
import * as service from './wallet.service.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { topupSchema, transferSchema, lockSchema } from './wallet.schemas.js';

const patientParam = z.object({ patientId: z.string().uuid('Mã bệnh nhân không hợp lệ') });
function actor(req: Request): Actor { return { id: req.user!.sub, email: req.user!.email }; }
function meta(req: Request): RequestMeta { return { requestId: req.requestId, ipAddress: req.ip }; }
function noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

export async function getAccount(req: Request, res: Response) {
  const { patientId } = patientParam.parse(req.params);
  noStore(res);
  res.json(await service.getAccount(patientId));
}
export async function topup(req: Request, res: Response) {
  const { patientId } = patientParam.parse(req.params);
  const input = topupSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.topup(patientId, input.amountVnd, input.bonusVnd, input.note ?? null, actor(req), meta(req)));
}
export async function transfer(req: Request, res: Response) {
  const { patientId } = patientParam.parse(req.params);
  const input = transferSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.transfer(patientId, input.toPatientId, input.amountVnd, actor(req), meta(req)));
}
export async function lock(req: Request, res: Response) {
  const { patientId } = patientParam.parse(req.params);
  const input = lockSchema.parse(req.body);
  noStore(res);
  res.json(await service.setLock(patientId, input.locked, actor(req), meta(req)));
}
