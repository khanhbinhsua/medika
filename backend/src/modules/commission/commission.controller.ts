import type { Request, Response } from 'express';
import { z } from 'zod';
import * as service from './commission.service.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { db } from '../../db/index.js';
import { setRatesSchema, listEntriesSchema, reportSchema, settingsSchema, referrerSchema, setReferrerSchema } from './commission.schemas.js';

const idParam = z.object({ id: z.string().uuid('Mã không hợp lệ') });
const patientParam = z.object({ patientId: z.string().uuid('Mã bệnh nhân không hợp lệ') });
const inactiveQuery = z.object({ includeInactive: z.coerce.boolean().optional() });
function actor(req: Request): Actor { return { id: req.user!.sub, email: req.user!.email }; }
function meta(req: Request): RequestMeta { return { requestId: req.requestId, ipAddress: req.ip }; }
function noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

export async function staff(_req: Request, res: Response) {
  noStore(res);
  res.json(await service.listStaff());
}
export async function rates(_req: Request, res: Response) {
  noStore(res);
  res.json(await service.listRates());
}
export async function setRates(req: Request, res: Response) {
  const input = setRatesSchema.parse(req.body);
  noStore(res);
  res.json(await service.setRates(input, actor(req), meta(req)));
}
export async function entries(req: Request, res: Response) {
  const q = listEntriesSchema.parse(req.query);
  noStore(res);
  res.json(await service.listEntries(q));
}
export async function markPaid(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  noStore(res);
  res.json(await service.markPaid(id, actor(req), meta(req)));
}
export async function report(req: Request, res: Response) {
  const q = reportSchema.parse(req.query);
  noStore(res);
  res.json(await service.report(q));
}
export async function staffKpi(req: Request, res: Response) {
  const q = reportSchema.parse(req.query);
  noStore(res);
  res.json(await service.staffKpi(q));
}
export async function exportReport(req: Request, res: Response) {
  const q = reportSchema.parse(req.query);
  const csv = await service.reportCsv(q);
  await db.transaction().execute((trx) =>
    writeAuditLog(trx, {
      requestId: req.requestId, actorId: req.user!.sub, actorEmail: req.user!.email,
      action: 'COMMISSION_REPORT_EXPORT', entityType: 'commission', reason: `${q.from}..${q.to}`, ipAddress: req.ip,
    }),
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="bao-cao-hoa-hong.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send(csv);
}

// ── Nhóm C #2 ──
export async function getSettings(_req: Request, res: Response) {
  noStore(res);
  res.json(await service.getSettings());
}
export async function setSettings(req: Request, res: Response) {
  const input = settingsSchema.parse(req.body);
  noStore(res);
  res.json(await service.setSettings(input, actor(req), meta(req)));
}
export async function listReferrers(req: Request, res: Response) {
  const { includeInactive } = inactiveQuery.parse(req.query);
  noStore(res);
  res.json(await service.listReferrers(includeInactive ?? false));
}
export async function createReferrer(req: Request, res: Response) {
  const input = referrerSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.createReferrer(input, actor(req), meta(req)));
}
export async function updateReferrer(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = referrerSchema.parse(req.body);
  noStore(res);
  res.json(await service.updateReferrer(id, input, actor(req), meta(req)));
}
export async function getReferral(req: Request, res: Response) {
  const { patientId } = patientParam.parse(req.params);
  noStore(res);
  res.json(await service.getReferral(patientId));
}
export async function setReferral(req: Request, res: Response) {
  const { patientId } = patientParam.parse(req.params);
  const input = setReferrerSchema.parse(req.body);
  noStore(res);
  res.json(await service.setReferral(patientId, input, actor(req), meta(req)));
}
export async function clearReferral(req: Request, res: Response) {
  const { patientId } = patientParam.parse(req.params);
  await service.clearReferral(patientId, actor(req), meta(req));
  res.status(204).end();
}
