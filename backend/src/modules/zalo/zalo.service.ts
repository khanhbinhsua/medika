import type { Transaction } from 'kysely';
import { db } from '../../db/index.js';
import type { Database } from '../../db/types.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError, ValidationError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { getOaProvider } from './zalo.provider.js';

export interface ConversationDto {
  id: string; oaUserId: string; displayName: string | null; patientId: string | null; patientMrn: string | null;
  status: string; unread: number; lastMessageAt: string;
}
export interface MessageDto { id: string; direction: string; content: string; sentByName: string | null; createdAt: string }
export interface ConversationDetailDto extends ConversationDto { messages: MessageDto[] }

function convQuery() {
  return db.selectFrom('zalo_conversations as c')
    .leftJoin('patients as p', 'p.id', 'c.patient_id')
    .select(['c.id', 'c.oa_user_id', 'c.display_name', 'c.patient_id', 'p.mrn as patient_mrn', 'c.status', 'c.unread', 'c.last_message_at']);
}
type ConvRow = { id: string; oa_user_id: string; display_name: string | null; patient_id: string | null; patient_mrn: string | null; status: string; unread: number; last_message_at: Date | string };
const toConv = (c: ConvRow): ConversationDto => ({
  id: c.id, oaUserId: c.oa_user_id, displayName: c.display_name, patientId: c.patient_id, patientMrn: c.patient_mrn,
  status: c.status, unread: c.unread, lastMessageAt: new Date(c.last_message_at).toISOString(),
});

export async function listConversations(): Promise<ConversationDto[]> {
  const rows = await convQuery().orderBy('c.last_message_at', 'desc').limit(200).execute();
  return rows.map(toConv);
}

export async function getConversation(id: string): Promise<ConversationDetailDto> {
  const c = await convQuery().where('c.id', '=', id).executeTakeFirst();
  if (!c) throw new NotFoundError('Hội thoại');
  const msgs = await db.selectFrom('zalo_messages as m').leftJoin('users as u', 'u.id', 'm.sent_by')
    .select(['m.id', 'm.direction', 'm.content', 'u.full_name as sent_by_name', 'm.created_at'])
    .where('m.conversation_id', '=', id).orderBy('m.created_at', 'asc').limit(500).execute();
  return {
    ...toConv(c),
    messages: msgs.map((m) => ({ id: m.id, direction: m.direction, content: m.content, sentByName: m.sent_by_name, createdAt: new Date(m.created_at).toISOString() })),
  };
}

async function ensureConversation(trx: Transaction<Database>, oaUserId: string, displayName: string | null): Promise<string> {
  const existing = await trx.selectFrom('zalo_conversations').select('id').where('oa_user_id', '=', oaUserId).executeTakeFirst();
  if (existing) {
    if (displayName) await trx.updateTable('zalo_conversations').set({ display_name: displayName }).where('id', '=', existing.id).execute();
    return existing.id;
  }
  const row = await trx.insertInto('zalo_conversations').values({ oa_user_id: oaUserId, display_name: displayName }).returning('id').executeTakeFirstOrThrow();
  return row.id;
}

/** Nhận tin vào (webhook Zalo OA, hoặc mô phỏng ở dev). Tạo/cập nhật hội thoại + tăng chưa đọc. */
export async function receiveInbound(oaUserId: string, displayName: string | null, text: string, providerMessageId?: string): Promise<string> {
  return db.transaction().execute(async (trx) => {
    const id = await ensureConversation(trx, oaUserId, displayName);
    await trx.insertInto('zalo_messages').values({ conversation_id: id, direction: 'in', content: text, provider_message_id: providerMessageId ?? null }).execute();
    await trx.updateTable('zalo_conversations').set((eb) => ({ last_message_at: new Date(), unread: eb('unread', '+', 1) })).where('id', '=', id).execute();
    return id;
  });
}

export async function reply(conversationId: string, text: string, actor: Actor, meta: RequestMeta): Promise<ConversationDetailDto> {
  const conv = await db.selectFrom('zalo_conversations').select(['id', 'oa_user_id']).where('id', '=', conversationId).executeTakeFirst();
  if (!conv) throw new NotFoundError('Hội thoại');
  const result = await getOaProvider().send(conv.oa_user_id, text);
  if (!result.ok) throw new ValidationError(`Gửi Zalo OA thất bại: ${result.error ?? 'không rõ'}`);
  await db.transaction().execute(async (trx) => {
    await trx.insertInto('zalo_messages').values({
      conversation_id: conversationId, direction: 'out', content: text, provider_message_id: result.providerMessageId ?? null, sent_by: actor.id,
    }).execute();
    await trx.updateTable('zalo_conversations').set({ last_message_at: new Date(), unread: 0 }).where('id', '=', conversationId).execute();
    await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'ZALO_REPLY', entityType: 'zalo_conversation', entityId: conversationId, ipAddress: meta.ipAddress });
  });
  return getConversation(conversationId);
}

export async function markRead(conversationId: string): Promise<void> {
  const r = await db.updateTable('zalo_conversations').set({ unread: 0 }).where('id', '=', conversationId).executeTakeFirst();
  if (!r.numUpdatedRows) throw new NotFoundError('Hội thoại');
}

export async function linkPatient(conversationId: string, patientId: string | null, actor: Actor, meta: RequestMeta): Promise<ConversationDetailDto> {
  await db.transaction().execute(async (trx) => {
    if (patientId) {
      const p = await trx.selectFrom('patients').select('id').where('id', '=', patientId).where('deleted_at', 'is', null).executeTakeFirst();
      if (!p) throw new NotFoundError('Bệnh nhân');
    }
    const r = await trx.updateTable('zalo_conversations').set({ patient_id: patientId }).where('id', '=', conversationId).returning('id').executeTakeFirst();
    if (!r) throw new NotFoundError('Hội thoại');
    await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'ZALO_LINK_PATIENT', entityType: 'zalo_conversation', entityId: conversationId, reason: patientId ?? 'bỏ liên kết', ipAddress: meta.ipAddress });
  });
  return getConversation(conversationId);
}
