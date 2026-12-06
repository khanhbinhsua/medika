import type { Request, Response } from 'express';
import { z } from 'zod';
import * as service from './inventory.service.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { db } from '../../db/index.js';
import {
  createItemSchema, updateItemSchema, receiveSchema, issueSchema, adjustSchema, reportSchema,
  transferSchema, warehouseSchema, createRequestSchema, rejectRequestSchema,
} from './inventory.schemas.js';
import type { PurchaseRequestStatus } from '../../db/types.js';

const idParam = z.object({ id: z.string().uuid('Mã vật tư không hợp lệ') });
const listQuery = z.object({ includeInactive: z.coerce.boolean().optional() });
const reqStatusQuery = z.object({ status: z.enum(['pending', 'approved', 'rejected', 'received', 'cancelled']).optional() });
function actor(req: Request): Actor { return { id: req.user!.sub, email: req.user!.email }; }
function meta(req: Request): RequestMeta { return { requestId: req.requestId, ipAddress: req.ip }; }
function noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

export async function list(req: Request, res: Response) {
  const { includeInactive } = listQuery.parse(req.query);
  noStore(res);
  res.json(await service.listItems(includeInactive ?? false));
}
export async function get(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  noStore(res);
  res.json(await service.getItem(id));
}
export async function create(req: Request, res: Response) {
  const input = createItemSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.createItem(input, actor(req), meta(req)));
}
export async function update(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = updateItemSchema.parse(req.body);
  noStore(res);
  res.json(await service.updateItem(id, input, actor(req), meta(req)));
}
export async function receive(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = receiveSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.receive(id, input, actor(req), meta(req)));
}
export async function issue(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = issueSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.issue(id, input, actor(req), meta(req)));
}
export async function adjust(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = adjustSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.adjust(id, input, actor(req), meta(req)));
}
export async function transfer(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = transferSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.transfer(id, input, actor(req), meta(req)));
}

// ── Kho ──
export async function warehouses(req: Request, res: Response) {
  const { includeInactive } = listQuery.parse(req.query);
  noStore(res);
  res.json(await service.listWarehouses(includeInactive ?? false));
}
export async function createWarehouse(req: Request, res: Response) {
  const input = warehouseSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.createWarehouse(input, actor(req), meta(req)));
}

// ── Phiếu yêu cầu mua ──
export async function listRequests(req: Request, res: Response) {
  const { status } = reqStatusQuery.parse(req.query);
  noStore(res);
  res.json(await service.listRequests(status as PurchaseRequestStatus | undefined));
}
export async function createRequest(req: Request, res: Response) {
  const input = createRequestSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.createRequest(input, actor(req), meta(req)));
}
export async function approveRequest(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  noStore(res);
  res.json(await service.approveRequest(id, actor(req), meta(req)));
}
export async function rejectRequest(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const { reason } = rejectRequestSchema.parse(req.body);
  noStore(res);
  res.json(await service.rejectRequest(id, reason, actor(req), meta(req)));
}
export async function receiveRequest(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  noStore(res);
  res.json(await service.receiveRequest(id, actor(req), meta(req)));
}
export async function cancelRequest(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  noStore(res);
  res.json(await service.cancelRequest(id, actor(req), meta(req)));
}

export async function report(req: Request, res: Response) {
  const q = reportSchema.parse(req.query);
  noStore(res);
  res.json(await service.report(q));
}
export async function exportReport(req: Request, res: Response) {
  const q = reportSchema.parse(req.query);
  const csv = await service.reportCsv(q);
  await db.transaction().execute((trx) =>
    writeAuditLog(trx, {
      requestId: req.requestId, actorId: req.user!.sub, actorEmail: req.user!.email,
      action: 'INVENTORY_REPORT_EXPORT', entityType: 'inventory_item', reason: `${q.from}..${q.to}`, ipAddress: req.ip,
    }),
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="bao-cao-nxt.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send(csv);
}
