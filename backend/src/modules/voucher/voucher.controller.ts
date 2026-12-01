import type { Request, Response } from 'express';
import { z } from 'zod';
import * as service from './voucher.service.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { createVoucherSchema, updateVoucherSchema } from './voucher.schemas.js';

const idParam = z.object({ id: z.string().uuid('Mã voucher không hợp lệ') });
function actor(req: Request): Actor { return { id: req.user!.sub, email: req.user!.email }; }
function meta(req: Request): RequestMeta { return { requestId: req.requestId, ipAddress: req.ip }; }
function noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

export async function list(_req: Request, res: Response) {
  noStore(res);
  res.json(await service.listVouchers());
}
export async function create(req: Request, res: Response) {
  const input = createVoucherSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.createVoucher(input, actor(req), meta(req)));
}
export async function update(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = updateVoucherSchema.parse(req.body);
  noStore(res);
  res.json(await service.updateVoucher(id, input, actor(req), meta(req)));
}
