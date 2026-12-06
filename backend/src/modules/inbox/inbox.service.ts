import type { Transaction } from 'kysely';
import { db } from '../../db/index.js';
import type { Database, InboxChannel } from '../../db/types.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError, ValidationError, ConflictError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { getFbProvider } from './inbox.provider.js';
import { resolveAutoReply } from '../chatbot/chatbot.service.js';
import type { LogCallInput } from './inbox.schemas.js';

export interface ThreadDto {
  id: string; channel: string; externalId: string; displayName: string | null;
  patientId: string | null; patientMrn: string | null; status: string; unread: number; lastMessageAt: string;
}
export interface MessageDto {
  id: string; direction: string; kind: string; content: string;
  callSeconds: number | null; recordingUrl: string | null; sentByName: string | null; createdAt: string;
}
export interface ThreadDetailDto extends ThreadDto { messages: MessageDto[] }

function threadQuery() {
  return db.selectFrom('inbox_threads as t')
    .leftJoin('patients as p', 'p.id', 't.patient_id')
    .select(['t.id', 't.channel', 't.external_id', 't.display_name', 't.patient_id', 'p.mrn as patient_mrn', 't.status', 't.unread', 't.last_message_at']);
}
type ThreadRow = {
  id: string; channel: string; external_id: string; display_name: string | null;
  patient_id: string | null; patient_mrn: string | null; status: string; unread: number; last_message_at: Date | string;
};
const toThread = (t: ThreadRow): ThreadDto => ({
  id: t.id, channel: t.channel, externalId: t.external_id, displayName: t.display_name,
  patientId: t.patient_id, patientMrn: t.patient_mrn, status: t.status, unread: t.unread,
  lastMessageAt: new Date(t.last_message_at).toISOString(),
});

export async function listThreads(channel?: InboxChannel): Promise<ThreadDto[]> {
  let q = threadQuery();
  if (channel) q = q.where('t.channel', '=', channel);
  const rows = await q.orderBy('t.last_message_at', 'desc').limit(200).execute();
  return rows.map(toThread);
}

export async function getThread(id: string): Promise<ThreadDetailDto> {
  const t = await threadQuery().where('t.id', '=', id).executeTakeFirst();
  if (!t) throw new NotFoundError('Hội thoại');
  const msgs = await db.selectFrom('inbox_messages as m').leftJoin('users as u', 'u.id', 'm.sent_by')
    .select(['m.id', 'm.direction', 'm.kind', 'm.content', 'm.call_seconds', 'm.recording_url', 'u.full_name as sent_by_name', 'm.created_at'])
    .where('m.thread_id', '=', id).orderBy('m.created_at', 'asc').limit(500).execute();
  return {
    ...toThread(t),
    messages: msgs.map((m) => ({
      id: m.id, direction: m.direction, kind: m.kind, content: m.content,
      callSeconds: m.call_seconds, recordingUrl: m.recording_url, sentByName: m.sent_by_name,
      createdAt: new Date(m.created_at).toISOString(),
    })),
  };
}

async function ensureThread(trx: Transaction<Database>, channel: InboxChannel, externalId: string, displayName: string | null): Promise<string> {
  const existing = await trx.selectFrom('inbox_threads').select('id').where('channel', '=', channel).where('external_id', '=', externalId).executeTakeFirst();
  if (existing) {
    if (displayName) await trx.updateTable('inbox_threads').set({ display_name: displayName }).where('id', '=', existing.id).execute();
    return existing.id;
  }
  const row = await trx.insertInto('inbox_threads').values({ channel, external_id: externalId, display_name: displayName }).returning('id').executeTakeFirstOrThrow();
  return row.id;
}

/** Tin Facebook đến (webhook / mô phỏng). Tạo/cập nhật hội thoại + tăng chưa đọc. */
export async function receiveFacebookInbound(psid: string, displayName: string | null, text: string, providerMessageId?: string): Promise<string> {
  const id = await db.transaction().execute(async (trx) => {
    const tid = await ensureThread(trx, 'facebook', psid, displayName);
    await trx.insertInto('inbox_messages').values({ thread_id: tid, direction: 'in', kind: 'text', content: text, provider_message_id: providerMessageId ?? null }).execute();
    await trx.updateTable('inbox_threads').set((eb) => ({ last_message_at: new Date(), unread: eb('unread', '+', 1) })).where('id', '=', tid).execute();
    return tid;
  });

  // Chatbot trả lời tự động — ngoài giao dịch; lỗi gửi KHÔNG được làm hỏng việc lưu tin đến.
  // Tin bot gửi lưu là 'out' với sent_by = null (không phải nhân viên nào).
  try {
    const answer = await resolveAutoReply(text);
    if (answer) {
      const r = await getFbProvider().send(psid, answer);
      if (r.ok) {
        await db.insertInto('inbox_messages').values({
          thread_id: id, direction: 'out', kind: 'text', content: answer, provider_message_id: r.providerMessageId ?? null,
        }).execute();
        await db.updateTable('inbox_threads').set({ last_message_at: new Date() }).where('id', '=', id).execute();
      }
    }
  } catch {
    /* bỏ qua lỗi bot */
  }
  return id;
}

export async function replyFacebook(threadId: string, text: string, actor: Actor, meta: RequestMeta): Promise<ThreadDetailDto> {
  const t = await db.selectFrom('inbox_threads').select(['id', 'channel', 'external_id']).where('id', '=', threadId).executeTakeFirst();
  if (!t) throw new NotFoundError('Hội thoại');
  if (t.channel !== 'facebook') throw new ConflictError('Chỉ trả lời được hội thoại Facebook');
  const result = await getFbProvider().send(t.external_id, text);
  if (!result.ok) throw new ValidationError(`Gửi Facebook thất bại: ${result.error ?? 'không rõ'}`);
  await db.transaction().execute(async (trx) => {
    await trx.insertInto('inbox_messages').values({
      thread_id: threadId, direction: 'out', kind: 'text', content: text, provider_message_id: result.providerMessageId ?? null, sent_by: actor.id,
    }).execute();
    await trx.updateTable('inbox_threads').set({ last_message_at: new Date(), unread: 0 }).where('id', '=', threadId).execute();
    await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'INBOX_REPLY', entityType: 'inbox_thread', entityId: threadId, reason: 'facebook', ipAddress: meta.ipAddress });
  });
  return getThread(threadId);
}

/** Ghi chú nội bộ trên bất kỳ hội thoại nào (không gửi ra ngoài). */
export async function addNote(threadId: string, text: string, actor: Actor, meta: RequestMeta): Promise<ThreadDetailDto> {
  const t = await db.selectFrom('inbox_threads').select('id').where('id', '=', threadId).executeTakeFirst();
  if (!t) throw new NotFoundError('Hội thoại');
  await db.transaction().execute(async (trx) => {
    await trx.insertInto('inbox_messages').values({ thread_id: threadId, direction: 'out', kind: 'note', content: text, sent_by: actor.id }).execute();
    await trx.updateTable('inbox_threads').set({ last_message_at: new Date() }).where('id', '=', threadId).execute();
    await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'INBOX_NOTE', entityType: 'inbox_thread', entityId: threadId, ipAddress: meta.ipAddress });
  });
  return getThread(threadId);
}

/**
 * Ghi nhận một cuộc gọi tổng đài vào hội thoại theo SỐ ĐIỆN THOẠI. Dùng cho cả webhook
 * tổng đài (actor hệ thống) lẫn nhân viên tự log. Cuộc gọi ĐẾN tăng chưa đọc.
 */
export async function logCall(input: LogCallInput, actor: Actor | null, meta: RequestMeta): Promise<string> {
  return db.transaction().execute(async (trx) => {
    const id = await ensureThread(trx, 'call', input.phone, input.displayName ?? null);
    const label = input.direction === 'in' ? 'Cuộc gọi đến' : 'Cuộc gọi đi';
    const content = input.note?.trim() ? `${label} — ${input.note.trim()}` : label;
    await trx.insertInto('inbox_messages').values({
      thread_id: id, direction: input.direction, kind: 'call', content,
      call_seconds: input.seconds ?? null, recording_url: input.recordingUrl ?? null, sent_by: actor?.id ?? null,
    }).execute();
    await trx.updateTable('inbox_threads').set((eb) => ({
      last_message_at: new Date(),
      unread: input.direction === 'in' ? eb('unread', '+', 1) : eb.ref('unread'),
    })).where('id', '=', id).execute();
    if (actor) {
      await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'INBOX_CALL_LOG', entityType: 'inbox_thread', entityId: id, reason: input.direction, ipAddress: meta.ipAddress });
    }
    return id;
  });
}

export async function markRead(threadId: string): Promise<void> {
  const r = await db.updateTable('inbox_threads').set({ unread: 0 }).where('id', '=', threadId).executeTakeFirst();
  if (!r.numUpdatedRows) throw new NotFoundError('Hội thoại');
}

export async function linkPatient(threadId: string, patientId: string | null, actor: Actor, meta: RequestMeta): Promise<ThreadDetailDto> {
  await db.transaction().execute(async (trx) => {
    if (patientId) {
      const p = await trx.selectFrom('patients').select('id').where('id', '=', patientId).where('deleted_at', 'is', null).executeTakeFirst();
      if (!p) throw new NotFoundError('Bệnh nhân');
    }
    const r = await trx.updateTable('inbox_threads').set({ patient_id: patientId }).where('id', '=', threadId).returning('id').executeTakeFirst();
    if (!r) throw new NotFoundError('Hội thoại');
    await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'INBOX_LINK_PATIENT', entityType: 'inbox_thread', entityId: threadId, reason: patientId ?? 'bỏ liên kết', ipAddress: meta.ipAddress });
  });
  return getThread(threadId);
}
