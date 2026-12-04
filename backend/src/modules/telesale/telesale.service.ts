import { db } from '../../db/index.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError, ConflictError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import type { CreateCampaignInput, AddTaskInput, UpdateTaskInput, LogCallInput, ListTasksQuery } from './telesale.schemas.js';

export interface CampaignDto {
  id: string; code: string; name: string; description: string | null; status: string;
  total: number; done: number; converted: number; createdAt: string;
}
export interface TaskDto {
  id: string; campaignId: string | null; campaignName: string | null; patientId: string; patientMrn: string;
  assignedTo: string | null; assigneeName: string | null; status: string; outcome: string | null;
  converted: boolean; callbackAt: string | null; note: string | null; createdAt: string;
}
export interface CallDto { id: string; outcome: string; note: string | null; callbackAt: string | null; calledByName: string | null; calledAt: string }
export interface TaskDetailDto extends TaskDto { calls: CallDto[] }

const iso = (v: Date | string | null) => (v ? new Date(v).toISOString() : null);

export interface StaffDto { id: string; fullName: string; role: string }
export async function listStaff(): Promise<StaffDto[]> {
  return db.selectFrom('users as u').innerJoin('roles as r', 'r.id', 'u.role_id')
    .select(['u.id', 'u.full_name as fullName', 'r.name as role'])
    .where('u.status', '=', 'active').orderBy('u.full_name').execute();
}

export async function listCampaigns(): Promise<CampaignDto[]> {
  const campaigns = await db.selectFrom('telesale_campaigns').selectAll().orderBy('created_at', 'desc').execute();
  const tasks = await db.selectFrom('telesale_tasks').select(['campaign_id', 'status', 'converted']).where('campaign_id', 'is not', null).execute();
  const agg = new Map<string, { total: number; done: number; converted: number }>();
  for (const t of tasks) {
    if (!t.campaign_id) continue;
    const a = agg.get(t.campaign_id) ?? { total: 0, done: 0, converted: 0 };
    a.total += 1;
    if (t.status === 'done') a.done += 1;
    if (t.converted) a.converted += 1;
    agg.set(t.campaign_id, a);
  }
  return campaigns.map((c) => {
    const a = agg.get(c.id) ?? { total: 0, done: 0, converted: 0 };
    return { id: c.id, code: c.code, name: c.name, description: c.description, status: c.status, total: a.total, done: a.done, converted: a.converted, createdAt: new Date(c.created_at).toISOString() };
  });
}

export async function createCampaign(input: CreateCampaignInput, actor: Actor, meta: RequestMeta): Promise<CampaignDto> {
  const id = await db.transaction().execute(async (trx) => {
    const row = await trx.insertInto('telesale_campaigns').values({ name: input.name, description: input.description ?? null, created_by: actor.id }).returning('id').executeTakeFirstOrThrow();
    await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'TELESALE_CAMPAIGN_CREATE', entityType: 'telesale_campaign', entityId: row.id, reason: input.name, ipAddress: meta.ipAddress });
    return row.id;
  });
  return (await listCampaigns()).find((c) => c.id === id)!;
}

export async function setCampaignStatus(id: string, status: 'active' | 'closed', actor: Actor, meta: RequestMeta): Promise<CampaignDto> {
  await db.transaction().execute(async (trx) => {
    const row = await trx.updateTable('telesale_campaigns').set({ status, updated_at: new Date() }).where('id', '=', id).returning('id').executeTakeFirst();
    if (!row) throw new NotFoundError('Chiến dịch');
    await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'TELESALE_CAMPAIGN_STATUS', entityType: 'telesale_campaign', entityId: id, reason: status, ipAddress: meta.ipAddress });
  });
  return (await listCampaigns()).find((c) => c.id === id)!;
}

function taskQuery() {
  return db.selectFrom('telesale_tasks as t')
    .innerJoin('patients as p', 'p.id', 't.patient_id')
    .leftJoin('telesale_campaigns as c', 'c.id', 't.campaign_id')
    .leftJoin('users as u', 'u.id', 't.assigned_to')
    .select([
      't.id', 't.campaign_id', 'c.name as campaign_name', 't.patient_id', 'p.mrn as patient_mrn',
      't.assigned_to', 'u.full_name as assignee_name', 't.status', 't.outcome', 't.converted',
      't.callback_at', 't.note', 't.created_at',
    ]);
}
type TaskRow = {
  id: string; campaign_id: string | null; campaign_name: string | null; patient_id: string; patient_mrn: string;
  assigned_to: string | null; assignee_name: string | null; status: string; outcome: string | null;
  converted: boolean; callback_at: Date | string | null; note: string | null; created_at: Date | string;
};
const toTask = (t: TaskRow): TaskDto => ({
  id: t.id, campaignId: t.campaign_id, campaignName: t.campaign_name, patientId: t.patient_id, patientMrn: t.patient_mrn,
  assignedTo: t.assigned_to, assigneeName: t.assignee_name, status: t.status, outcome: t.outcome,
  converted: t.converted, callbackAt: iso(t.callback_at), note: t.note, createdAt: new Date(t.created_at).toISOString(),
});

export async function listTasks(q: ListTasksQuery): Promise<TaskDto[]> {
  let query = taskQuery();
  if (q.campaignId) query = query.where('t.campaign_id', '=', q.campaignId);
  if (q.assignedTo) query = query.where('t.assigned_to', '=', q.assignedTo);
  if (q.status) query = query.where('t.status', '=', q.status);
  if (q.due) query = query.where('t.status', '<>', 'done');
  const rows = await query.orderBy('t.callback_at', 'asc').orderBy('t.created_at', 'desc').limit(500).execute();
  return rows.map(toTask);
}

export async function addTask(input: AddTaskInput, actor: Actor, meta: RequestMeta): Promise<TaskDto> {
  const p = await db.selectFrom('patients').select('id').where('id', '=', input.patientId).where('deleted_at', 'is', null).executeTakeFirst();
  if (!p) throw new NotFoundError('Bệnh nhân');
  const id = await db.transaction().execute(async (trx) => {
    if (input.campaignId) {
      const dup = await trx.selectFrom('telesale_tasks').select('id').where('campaign_id', '=', input.campaignId).where('patient_id', '=', input.patientId).executeTakeFirst();
      if (dup) throw new ConflictError('Khách đã có trong chiến dịch này');
    }
    const row = await trx.insertInto('telesale_tasks').values({
      campaign_id: input.campaignId ?? null, patient_id: input.patientId, assigned_to: input.assignedTo ?? null, note: input.note ?? null, created_by: actor.id,
    }).returning('id').executeTakeFirstOrThrow();
    await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'TELESALE_TASK_ADD', entityType: 'telesale_task', entityId: row.id, ipAddress: meta.ipAddress });
    return row.id;
  });
  return (await taskQuery().where('t.id', '=', id).executeTakeFirstOrThrow().then(toTask));
}

export async function updateTask(id: string, input: UpdateTaskInput, actor: Actor, meta: RequestMeta): Promise<TaskDto> {
  await db.transaction().execute(async (trx) => {
    const row = await trx.updateTable('telesale_tasks').set({
      ...(input.assignedTo !== undefined ? { assigned_to: input.assignedTo } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.note !== undefined ? { note: input.note } : {}),
      updated_at: new Date(),
    }).where('id', '=', id).returning('id').executeTakeFirst();
    if (!row) throw new NotFoundError('Đầu việc');
    await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'TELESALE_TASK_UPDATE', entityType: 'telesale_task', entityId: id, ipAddress: meta.ipAddress });
  });
  return taskQuery().where('t.id', '=', id).executeTakeFirstOrThrow().then(toTask);
}

const DONE_OUTCOMES = new Set(['converted', 'refused', 'wrong_number']);

export async function logCall(taskId: string, input: LogCallInput, actor: Actor, meta: RequestMeta): Promise<TaskDetailDto> {
  await db.transaction().execute(async (trx) => {
    const task = await trx.selectFrom('telesale_tasks').select(['id', 'converted']).where('id', '=', taskId).executeTakeFirst();
    if (!task) throw new NotFoundError('Đầu việc');
    const callbackAt = input.outcome === 'callback' && input.callbackAt ? new Date(input.callbackAt) : null;
    await trx.insertInto('telesale_calls').values({
      task_id: taskId, outcome: input.outcome, note: input.note ?? null, callback_at: callbackAt, called_by: actor.id,
    }).execute();
    await trx.updateTable('telesale_tasks').set({
      outcome: input.outcome,
      status: DONE_OUTCOMES.has(input.outcome) ? 'done' : 'in_progress',
      converted: task.converted || input.outcome === 'converted',
      callback_at: callbackAt,
      updated_at: new Date(),
    }).where('id', '=', taskId).execute();
    await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'TELESALE_CALL_LOG', entityType: 'telesale_task', entityId: taskId, reason: input.outcome, ipAddress: meta.ipAddress });
  });
  return getTask(taskId);
}

export async function getTask(id: string): Promise<TaskDetailDto> {
  const t = await taskQuery().where('t.id', '=', id).executeTakeFirst();
  if (!t) throw new NotFoundError('Đầu việc');
  const calls = await db.selectFrom('telesale_calls as cl').leftJoin('users as u', 'u.id', 'cl.called_by')
    .select(['cl.id', 'cl.outcome', 'cl.note', 'cl.callback_at', 'u.full_name as called_by_name', 'cl.called_at'])
    .where('cl.task_id', '=', id).orderBy('cl.called_at', 'desc').execute();
  return {
    ...toTask(t),
    calls: calls.map((c) => ({ id: c.id, outcome: c.outcome, note: c.note, callbackAt: iso(c.callback_at), calledByName: c.called_by_name, calledAt: new Date(c.called_at).toISOString() })),
  };
}
