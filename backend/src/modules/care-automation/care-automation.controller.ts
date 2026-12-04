import type { Request, Response } from 'express';
import { z } from 'zod';
import * as service from './care-automation.service.js';
import { db } from '../../db/index.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { createRuleSchema, updateRuleSchema, runSchema } from './care-automation.schemas.js';

const idParam = z.object({ id: z.string().uuid('Mã không hợp lệ') });

function actor(req: Request): Actor {
  return { id: req.user!.sub, email: req.user!.email };
}
function meta(req: Request): RequestMeta {
  return { requestId: req.requestId, ipAddress: req.ip };
}
function noStore(res: Response) {
  res.setHeader('Cache-Control', 'no-store');
}

export async function listRules(_req: Request, res: Response) {
  noStore(res);
  res.json(await service.listRules());
}

export async function createRule(req: Request, res: Response) {
  const input = createRuleSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.createRule(input, actor(req), meta(req)));
}

export async function updateRule(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = updateRuleSchema.parse(req.body);
  noStore(res);
  res.json(await service.updateRule(id, input));
}

export async function deleteRule(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  await service.deleteRule(id);
  res.status(204).end();
}

export async function ruleActivity(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  noStore(res);
  res.json(await service.ruleActivity(id));
}

export async function run(req: Request, res: Response) {
  const { ruleId } = runSchema.parse(req.body ?? {});
  const results = await service.runAutomation({ ruleId });
  await db.transaction().execute((trx) =>
    writeAuditLog(trx, {
      requestId: req.requestId,
      actorId: req.user!.sub,
      actorEmail: req.user!.email,
      action: 'CARE_AUTOMATION_RUN',
      entityType: 'care_automation_rule',
      ...(ruleId ? { entityId: ruleId } : {}),
      reason: `rules=${results.length} sent=${results.reduce((a, r) => a + r.sent, 0)}`,
      ipAddress: req.ip,
    }),
  );
  noStore(res);
  res.json(results);
}
