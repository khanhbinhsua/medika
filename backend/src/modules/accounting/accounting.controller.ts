import type { Request, Response } from 'express';
import { z } from 'zod';
import * as service from './accounting.service.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import type { SupplierInvoiceStatus } from '../../db/types.js';
import {
  supplierSchema,
  invoiceSchema,
  paySchema,
  cashEntrySchema,
  cashQuerySchema,
  periodSchema,
} from './accounting.schemas.js';

const idParam = z.object({ id: z.string().uuid('Mã không hợp lệ') });
const inactiveQuery = z.object({ includeInactive: z.coerce.boolean().optional() });
const invoiceQuery = z.object({
  supplierId: z.string().uuid().optional(),
  status: z.enum(['open', 'partial', 'paid', 'cancelled']).optional(),
});

function actor(req: Request): Actor {
  return { id: req.user!.sub, email: req.user!.email };
}
function meta(req: Request): RequestMeta {
  return { requestId: req.requestId, ipAddress: req.ip };
}
function noStore(res: Response) {
  res.setHeader('Cache-Control', 'no-store');
}

// ── Nhà cung cấp ──
export async function listSuppliers(req: Request, res: Response) {
  const { includeInactive } = inactiveQuery.parse(req.query);
  noStore(res);
  res.json(await service.listSuppliers(includeInactive ?? false));
}
export async function createSupplier(req: Request, res: Response) {
  const input = supplierSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.createSupplier(input, actor(req), meta(req)));
}
export async function updateSupplier(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = supplierSchema.parse(req.body);
  noStore(res);
  res.json(await service.updateSupplier(id, input, actor(req), meta(req)));
}

// ── Công nợ NCC ──
export async function listInvoices(req: Request, res: Response) {
  const q = invoiceQuery.parse(req.query);
  noStore(res);
  res.json(await service.listInvoices(q.supplierId, q.status as SupplierInvoiceStatus | undefined));
}
export async function createInvoice(req: Request, res: Response) {
  const input = invoiceSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.createInvoice(input, actor(req), meta(req)));
}
export async function payInvoice(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = paySchema.parse(req.body);
  noStore(res);
  res.json(await service.payInvoice(id, input, actor(req), meta(req)));
}

// ── Sổ quỹ ──
export async function cashBook(req: Request, res: Response) {
  const q = cashQuerySchema.parse(req.query);
  noStore(res);
  res.json(await service.listCashEntries(q));
}
export async function createCashEntry(req: Request, res: Response) {
  const input = cashEntrySchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.createCashEntry(input, actor(req), meta(req)));
}

// ── Chốt sổ ──
export async function closedPeriods(_req: Request, res: Response) {
  noStore(res);
  res.json(await service.listClosedPeriods());
}
export async function closePeriod(req: Request, res: Response) {
  const { period } = periodSchema.parse(req.body);
  noStore(res);
  await service.closePeriod(period, actor(req), meta(req));
  res.status(204).end();
}
export async function reopenPeriod(req: Request, res: Response) {
  const { period } = periodSchema.parse(req.body);
  noStore(res);
  await service.reopenPeriod(period, actor(req), meta(req));
  res.status(204).end();
}
