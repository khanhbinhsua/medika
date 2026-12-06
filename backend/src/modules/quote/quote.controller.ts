import type { Request, Response } from 'express';
import { z } from 'zod';
import * as service from './quote.service.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { createQuoteSchema, addLineSchema, updateQuoteSchema, setStatusSchema, listQuotesSchema } from './quote.schemas.js';

const idParam = z.object({ id: z.string().uuid('Mã báo giá không hợp lệ') });
const lineParam = z.object({ id: z.string().uuid(), lineId: z.string().uuid('Mã dòng không hợp lệ') });
const patientParam = z.object({ patientId: z.string().uuid('Mã bệnh nhân không hợp lệ') });

function actor(req: Request): Actor { return { id: req.user!.sub, email: req.user!.email }; }
function meta(req: Request): RequestMeta { return { requestId: req.requestId, ipAddress: req.ip }; }
function noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

export async function listQuotes(req: Request, res: Response) {
  const q = listQuotesSchema.parse(req.query);
  noStore(res);
  res.json(await service.listQuotes(q));
}
export async function createQuote(req: Request, res: Response) {
  const input = createQuoteSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.createQuote(input, actor(req), meta(req)));
}
export async function getQuote(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  noStore(res);
  res.json(await service.getQuote(id));
}
export async function addLine(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = addLineSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.addLine(id, input, actor(req), meta(req)));
}
export async function removeLine(req: Request, res: Response) {
  const { id, lineId } = lineParam.parse(req.params);
  noStore(res);
  res.json(await service.removeLine(id, lineId, actor(req), meta(req)));
}
export async function updateQuote(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = updateQuoteSchema.parse(req.body);
  noStore(res);
  res.json(await service.updateQuote(id, input, actor(req), meta(req)));
}
export async function setStatus(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = setStatusSchema.parse(req.body);
  noStore(res);
  res.json(await service.setStatus(id, input, actor(req), meta(req)));
}
export async function convert(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  noStore(res);
  res.status(201).json(await service.convert(id, actor(req), meta(req)));
}
export async function deleteQuote(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  await service.deleteQuote(id, actor(req), meta(req));
  res.status(204).end();
}
export async function patientQuotes(req: Request, res: Response) {
  const { patientId } = patientParam.parse(req.params);
  noStore(res);
  res.json(await service.listByPatient(patientId));
}
