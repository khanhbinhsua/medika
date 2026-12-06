import type { Transaction } from 'kysely';
import { db } from '../../db/index.js';
import type { Database, IntegrationSystem } from '../../db/types.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError, ValidationError } from '../../middleware/errors.js';
import { generateDek, wrapDek, unwrapDek, encryptBuffer, decryptBuffer, zeroize } from '../../crypto/field-encryption.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { getConnector, type ConnectorResult } from './integration.connectors.js';
import type { SaveIntegrationInput, ListSyncLogQuery } from './integration.schemas.js';

export interface IntegrationSettingsDto {
  system: string;
  enabled: boolean;
  baseUrl: string | null;
  hasKey: boolean;
  note: string | null;
  updatedAt: string | null;
}
export interface SyncLogDto {
  id: string; system: string; direction: string; eventType: string; status: string; message: string | null; createdAt: string;
}

export async function listSettings(): Promise<IntegrationSettingsDto[]> {
  const rows = await db.selectFrom('integration_settings').selectAll().execute();
  const order: Record<string, number> = { his: 0, lis: 1, pacs: 2, erp: 3 };
  return rows
    .map((r) => ({
      system: r.system,
      enabled: r.enabled,
      baseUrl: r.base_url,
      hasKey: r.api_key_enc != null,
      note: r.note,
      updatedAt: new Date(r.updated_at).toISOString(),
    }))
    .sort((a, b) => (order[a.system] ?? 9) - (order[b.system] ?? 9));
}

export async function saveSettings(system: IntegrationSystem, input: SaveIntegrationInput, actor: Actor, meta: RequestMeta): Promise<IntegrationSettingsDto[]> {
  const current = await db.selectFrom('integration_settings').selectAll().where('system', '=', system).executeTakeFirst();
  if (!current) throw new NotFoundError('Hệ thống tích hợp');

  const patch: Record<string, unknown> = { enabled: input.enabled, updated_by: actor.id, updated_at: new Date() };
  if (input.baseUrl !== undefined) patch.base_url = input.baseUrl;
  if (input.note !== undefined) patch.note = input.note;

  // Chỉ cập nhật khoá khi người dùng nhập mới (không gửi = giữ khoá cũ).
  if (input.apiKey) {
    const dek = generateDek();
    try {
      patch.api_key_enc = encryptBuffer(Buffer.from(input.apiKey, 'utf8'), dek);
      const { wrapped, kekReference } = await wrapDek(dek);
      patch.dek_wrapped = wrapped;
      patch.kek_reference = kekReference;
    } finally {
      zeroize(dek);
    }
  }

  const willHaveUrl = input.baseUrl !== undefined ? input.baseUrl : current.base_url;
  if (input.enabled && !willHaveUrl) throw new ValidationError('Cần nhập endpoint trước khi bật tích hợp');

  await db.transaction().execute(async (trx) => {
    await trx.updateTable('integration_settings').set(patch).where('system', '=', system).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'INTEGRATION_SETTINGS_SAVE', entityType: 'integration_settings', entityId: system,
      reason: input.enabled ? 'bật' : 'tắt', ipAddress: meta.ipAddress,
    });
  });
  return listSettings();
}

export async function testConnection(system: IntegrationSystem, actor: Actor, meta: RequestMeta): Promise<ConnectorResult> {
  const row = await db.selectFrom('integration_settings').selectAll().where('system', '=', system).executeTakeFirst();
  if (!row) throw new NotFoundError('Hệ thống tích hợp');

  let apiKey: string | null = null;
  if (row.api_key_enc && row.dek_wrapped) {
    const dek = await unwrapDek(row.dek_wrapped);
    try { apiKey = decryptBuffer(row.api_key_enc, dek).toString('utf8'); } finally { zeroize(dek); }
  }

  const result = await getConnector(system).ping({ baseUrl: row.base_url ?? '', apiKey });
  await recordSync({
    system, direction: 'test', eventType: 'ping',
    status: result.ok ? 'success' : 'failure', message: result.message, createdBy: actor.id,
    meta, actor,
  });
  return result;
}

export async function listSyncLog(q: ListSyncLogQuery): Promise<SyncLogDto[]> {
  let query = db.selectFrom('integration_sync_log').selectAll();
  if (q.system) query = query.where('system', '=', q.system);
  const rows = await query.orderBy('created_at', 'desc').limit(100).execute();
  return rows.map((r) => ({
    id: r.id, system: r.system, direction: r.direction, eventType: r.event_type,
    status: r.status, message: r.message, createdAt: new Date(r.created_at).toISOString(),
  }));
}

/** Ghi một dòng nhật ký đồng bộ (dùng chung cho test + connector thật sau này). */
export async function recordSync(e: {
  system: string; direction: string; eventType: string; status: string; message?: string | null;
  createdBy?: string | null; trx?: Transaction<Database>; meta?: RequestMeta; actor?: Actor;
}): Promise<void> {
  const ex = e.trx ?? db;
  await ex.insertInto('integration_sync_log').values({
    system: e.system, direction: e.direction, event_type: e.eventType,
    status: e.status, message: e.message ?? null, created_by: e.createdBy ?? null,
  }).execute();
  if (e.meta && e.actor && !e.trx) {
    await db.transaction().execute((trx) =>
      writeAuditLog(trx, {
        requestId: e.meta!.requestId, actorId: e.actor!.id, actorEmail: e.actor!.email,
        action: 'INTEGRATION_SYNC', entityType: 'integration_settings', entityId: e.system,
        outcome: e.status === 'success' ? 'success' : 'failure', reason: e.eventType, ipAddress: e.meta!.ipAddress,
      }),
    );
  }
}
