import { db } from '../../db/index.js';
import { env } from '../../config/env.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { ValidationError } from '../../middleware/errors.js';
import { generateDek, wrapDek, unwrapDek, encryptBuffer, decryptBuffer, zeroize } from '../../crypto/field-encryption.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import type { SaveOaSettingsInput } from './zalo.schemas.js';

export interface OaSendResult { ok: boolean; providerMessageId?: string; error?: string }
export interface ZaloOaSettingsDto {
  enabled: boolean;
  sendEndpoint: string | null;
  hasAccessToken: boolean;
  hasWebhookSecret: boolean;
  updatedAt: string | null;
}
export interface ActiveOaConfig { accessToken: string; sendEndpoint: string }

export async function getOaSettings(): Promise<ZaloOaSettingsDto> {
  const r = await db.selectFrom('zalo_oa_settings').selectAll().where('id', '=', 'default').executeTakeFirst();
  if (!r) return { enabled: false, sendEndpoint: null, hasAccessToken: false, hasWebhookSecret: false, updatedAt: null };
  return {
    enabled: r.enabled,
    sendEndpoint: r.send_endpoint,
    hasAccessToken: r.access_token_enc != null,
    hasWebhookSecret: r.webhook_secret != null,
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function saveOaSettings(
  input: SaveOaSettingsInput,
  actor: Actor,
  meta: RequestMeta,
): Promise<ZaloOaSettingsDto> {
  const current = await db.selectFrom('zalo_oa_settings').selectAll().where('id', '=', 'default').executeTakeFirst();
  const hasExistingToken = current?.access_token_enc != null;

  const patch: Record<string, unknown> = { enabled: input.enabled, updated_by: actor.id, updated_at: new Date() };
  if (input.sendEndpoint !== undefined) patch.send_endpoint = input.sendEndpoint?.trim() || null;
  if (input.webhookSecret !== undefined) patch.webhook_secret = input.webhookSecret?.trim() || null;

  if (input.accessToken && input.accessToken.trim()) {
    const dek = generateDek();
    try {
      patch.access_token_enc = encryptBuffer(Buffer.from(input.accessToken.trim(), 'utf8'), dek);
      const { wrapped, kekReference } = await wrapDek(dek);
      patch.dek_wrapped = wrapped;
      patch.kek_reference = kekReference;
    } finally {
      zeroize(dek);
    }
  }

  const willHaveToken = input.accessToken?.trim() ? true : hasExistingToken;
  if (input.enabled && !willHaveToken) throw new ValidationError('Cần nhập Access token trước khi bật Zalo OA');

  await db.transaction().execute(async (trx) => {
    await trx.updateTable('zalo_oa_settings').set(patch).where('id', '=', 'default').execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'ZALO_OA_SETTINGS_SAVE', entityType: 'zalo_oa_settings',
      reason: input.enabled ? 'bật' : 'tắt', ipAddress: meta.ipAddress,
    });
  });
  invalidate();
  return getOaSettings();
}

// ── Cấu hình đang hoạt động (cache ngắn) ──
interface ActiveRow { enabled: boolean; accessToken: string | null; sendEndpoint: string; webhookSecret: string | null }
let cache: ActiveRow | undefined;
let cacheAt = 0;
const CACHE_MS = 15_000;
function invalidate() { cache = undefined; }

async function loadActive(): Promise<ActiveRow> {
  const now = Date.now();
  if (cache !== undefined && now - cacheAt < CACHE_MS) return cache;
  const r = await db.selectFrom('zalo_oa_settings').selectAll().where('id', '=', 'default').executeTakeFirst();
  cacheAt = now;
  let accessToken: string | null = null;
  if (r?.access_token_enc && r.dek_wrapped) {
    const dek = await unwrapDek(r.dek_wrapped);
    try { accessToken = decryptBuffer(r.access_token_enc, dek).toString('utf8'); } finally { zeroize(dek); }
  }
  cache = {
    enabled: r?.enabled ?? false,
    accessToken,
    sendEndpoint: r?.send_endpoint?.trim() || env.ZALO_OA_SEND_ENDPOINT,
    webhookSecret: r?.webhook_secret ?? null,
  };
  return cache;
}

/** Cấu hình gửi Zalo OA đang bật (null nếu chưa bật/đủ) — dùng bởi provider. */
export async function loadActiveOaConfig(): Promise<ActiveOaConfig | null> {
  const a = await loadActive();
  if (!a.enabled || !a.accessToken) return null;
  return { accessToken: a.accessToken, sendEndpoint: a.sendEndpoint };
}

/** Secret bảo vệ webhook: ưu tiên cấu hình trong app, nếu không có thì fallback về env. */
export async function getActiveWebhookSecret(): Promise<string | undefined> {
  const a = await loadActive();
  return a.webhookSecret ?? env.ZALO_OA_WEBHOOK_SECRET;
}

/** Gọi API Zalo OA Customer Service message (text tự do). Access token gửi trong header. */
export async function rawSendOa(sendEndpoint: string, accessToken: string, oaUserId: string, text: string): Promise<OaSendResult> {
  try {
    const res = await fetch(sendEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', access_token: accessToken },
      body: JSON.stringify({ recipient: { user_id: oaUserId }, message: { text } }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: number; message?: string; data?: { message_id?: string } };
    if (body.error && body.error !== 0) return { ok: false, error: `zalo_oa_error_${body.error}` };
    return { ok: true, ...(body.data?.message_id ? { providerMessageId: body.data.message_id } : {}) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 120) : 'send_failed' };
  }
}

export async function testSend(oaUserId: string, text: string, actor: Actor, meta: RequestMeta): Promise<OaSendResult> {
  const cfg = await loadActiveOaConfig();
  if (!cfg) throw new ValidationError('Zalo OA chưa bật hoặc chưa cấu hình đủ');
  const result = await rawSendOa(cfg.sendEndpoint, cfg.accessToken, oaUserId, text);
  await db.transaction().execute((trx) =>
    writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'ZALO_OA_TEST_SEND', entityType: 'zalo_oa_settings',
      outcome: result.ok ? 'success' : 'failure', reason: result.ok ? 'ok' : (result.error ?? 'failed'), ipAddress: meta.ipAddress,
    }),
  );
  return result;
}
