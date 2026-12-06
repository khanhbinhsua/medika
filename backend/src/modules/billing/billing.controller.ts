import type { Request, Response } from 'express';
import { z } from 'zod';
import * as service from './billing.service.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { createOrderSchema, addLineSchema, takePaymentSchema, listOrdersSchema } from './billing.schemas.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { db } from '../../db/index.js';

const idParam = z.object({ id: z.string().uuid('Mã đơn không hợp lệ') });
const lineParam = z.object({ id: z.string().uuid(), lineId: z.string().uuid('Mã dòng không hợp lệ') });
const patientParam = z.object({ patientId: z.string().uuid('Mã bệnh nhân không hợp lệ') });

function actor(req: Request): Actor { return { id: req.user!.sub, email: req.user!.email }; }
function meta(req: Request): RequestMeta { return { requestId: req.requestId, ipAddress: req.ip }; }
function noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

export async function catalog(req: Request, res: Response) {
  const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
  res.json(await service.getCatalog(branchId));
}
export async function createOrder(req: Request, res: Response) {
  const input = createOrderSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.createOrder(input, actor(req), meta(req)));
}
export async function listOrders(req: Request, res: Response) {
  const q = listOrdersSchema.parse(req.query);
  noStore(res);
  res.json(await service.listOrders(q));
}
export async function receivables(_req: Request, res: Response) {
  noStore(res);
  res.json(await service.receivables());
}
export async function getOrder(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  noStore(res);
  res.json(await service.getOrder(id));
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
export async function takePayment(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = takePaymentSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.takePayment(id, input, actor(req), meta(req)));
}
export async function cancelOrder(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  await service.cancelOrder(id, actor(req), meta(req));
  res.status(204).end();
}
const voucherBody = z.object({ code: z.string().trim().min(2).max(40) });
const adjParam = z.object({ id: z.string().uuid(), adjId: z.string().uuid('Mã khoản giảm không hợp lệ') });
export async function applyVoucher(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const { code } = voucherBody.parse(req.body);
  noStore(res);
  res.json(await service.applyVoucher(id, code, actor(req), meta(req)));
}
export async function removeAdjustment(req: Request, res: Response) {
  const { id, adjId } = adjParam.parse(req.params);
  noStore(res);
  res.json(await service.removeAdjustment(id, adjId, actor(req), meta(req)));
}
const redeemBody = z.object({ points: z.coerce.number().int().min(1) });
export async function redeemPoints(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const { points } = redeemBody.parse(req.body);
  noStore(res);
  res.json(await service.redeemToOrder(id, points, actor(req), meta(req)));
}
const staffBody = z.object({ staffId: z.string().uuid().nullable() });
export async function setOrderStaff(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const { staffId } = staffBody.parse(req.body);
  noStore(res);
  res.json(await service.setOrderStaff(id, staffId, actor(req), meta(req)));
}
export async function patientOrders(req: Request, res: Response) {
  const { patientId } = patientParam.parse(req.params);
  noStore(res);
  res.json(await service.listByPatient(patientId));
}
export async function patientPackages(req: Request, res: Response) {
  const { patientId } = patientParam.parse(req.params);
  noStore(res);
  res.json(await service.listPatientPackages(patientId));
}
export async function exportOrders(req: Request, res: Response) {
  const q = listOrdersSchema.parse(req.query);
  const csv = await service.exportOrdersCsv(q);
  await db.transaction().execute((trx) =>
    writeAuditLog(trx, {
      requestId: req.requestId, actorId: req.user!.sub, actorEmail: req.user!.email,
      action: 'ORDER_EXPORT', entityType: 'order', reason: 'so-thanh-toan', ipAddress: req.ip,
    }),
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="so-thanh-toan.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send(csv);
}
