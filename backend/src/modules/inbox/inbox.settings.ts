import { db } from '../../db/index.js';
import { env } from '../../config/env.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { ValidationError } from '../../middleware/errors.js';
import { generateDek, wrapDek, unwrapDek, encryptBuffer, decryptBuffer, zeroize } from '../../crypto/field-encryption.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import type { SaveInboxSettingsInput } from './inbox.schemas.js';

export interface FbSendResult { ok: boolean; providerMessageId?: string; error?: string }
export interface InboxSettingsDto {
  fbEnabled: boolean;
  fbSendEndpoint: string | null;
  hasFbPageToken: boolean;
  hasFbVerifyToken: boolean;
  hasFbWebhookSecret: boolean;
  hasCallWebhookSecret: boolean;
  updatedAt: string | null;
}
export interface ActiveFbConfig { pageToken: string; sendEndpoint: string }

export async function getInboxSettings(): Promise<InboxSettingsDto> {
  const r = await db.selectFrom('inbox_settings').selectAll().where('id', '=', 'default').executeTakeFirst();
  if (!r) return { fbEnabled: false, fbSendEndpoint: null, hasFbPageToken: false, hasFbVerifyToken: false, hasFbWebhookSecret: false, hasCallWebhookSecret: false, updatedAt: null };
  return {
    fbEnabled: r.fb_enabled,
    fbSendEndpoint: r.fb_send_endpoint,
    hasFbPageToken: r.fb_page_token_enc != null,
    hasFbVerifyToken: r.fb_verify_token != null,
    hasFbWebhookSecret: r.fb_webhook_secret != null,
    hasCallWebhookSecret: r.call_webhook_secret != null,
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function saveInboxSettings(input: SaveInboxSettingsInput, actor: Actor, meta: RequestMeta): Promise<InboxSettingsDto> {
  const current = await db.selectFrom('inbox_settings').selectAll().where('id', '=', 'default').executeTakeFirst();
  const hasExistingToken = current?.fb_page_token_enc != null;

  const patch: Record<string, unknown> = { fb_enabled: input.fbEnabled, updated_by: actor.id, updated_at: new Date() };
  if (input.fbSendEndpoint !== undefined) patch.fb_send_endpoint = input.fbSendEndpoint?.trim() || null;
  if (input.fbVerifyToken !== undefined) patch.fb_verify_token = input.fbVerifyToken?.trim() || null;
  if (input.fbWebhookSecret !== undefined) patch.fb_webhook_secret = input.fbWebhookSecret?.trim() || null;
  if (input.callWebhookSecret !== undefined) patch.call_webhook_secret = input.callWebhookSecret?.trim() || null;

  if (input.fbPageToken && input.fbPageToken.trim()) {
    const dek = generateDek();
    try {
      patch.fb_page_token_enc = encryptBuffer(Buffer.from(input.fbPageToken.trim(), 'utf8'), dek);
      const { wrapped, kekReference } = await wrapDek(dek);
      patch.fb_dek_wrapped = wrapped;
      patch.fb_kek_reference = kekReference;
    } finally {
      zeroize(dek);
    }
  }

  const willHaveToken = input.fbPageToken?.trim() ? true : hasExistingToken;
  if (input.fbEnabled && !willHaveToken) throw new ValidationError('Cần nhập Page token trước khi bật Facebook');

  await db.transaction().execute(async (trx) => {
    await trx.updateTable('inbox_settings').set(patch).where('id', '=', 'default').execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'INBOX_SETTINGS_SAVE', entityType: 'inbox_settings',
      reason: input.fbEnabled ? 'bật FB' : 'tắt FB', ipAddress: meta.ipAddress,
    });
  });
  invalidate();
  return getInboxSettings();
}

// ── Cấu hình đang hoạt động (cache ngắn) ──
interface ActiveRow {
  fbEnabled: boolean; fbPageToken: string | null; fbSendEndpoint: string;
  fbVerifyToken: string | null; fbWebhookSecret: string | null; callWebhookSecret: string | null;
}
let cache: ActiveRow | undefined;
let cacheAt = 0;
const CACHE_MS = 15_000;
function invalidate() { cache = undefined; }

async function loadActive(): Promise<ActiveRow> {
  const now = Date.now();
  if (cache !== undefined && now - cacheAt < CACHE_MS) return cache;
  const r = await db.selectFrom('inbox_settings').selectAll().where('id', '=', 'default').executeTakeFirst();
  cacheAt = now;
  let fbPageToken: string | null = null;
  if (r?.fb_page_token_enc && r.fb_dek_wrapped) {
    const dek = await unwrapDek(r.fb_dek_wrapped);
    try { fbPageToken = decryptBuffer(r.fb_page_token_enc, dek).toString('utf8'); } finally { zeroize(dek); }
  }
  cache = {
    fbEnabled: r?.fb_enabled ?? false,
    fbPageToken,
    fbSendEndpoint: r?.fb_send_endpoint?.trim() || env.FB_GRAPH_SEND_ENDPOINT,
    fbVerifyToken: r?.fb_verify_token ?? null,
    fbWebhookSecret: r?.fb_webhook_secret ?? null,
    callWebhookSecret: r?.call_webhook_secret ?? null,
  };
  return cache;
}

export async function loadActiveFbConfig(): Promise<ActiveFbConfig | null> {
  const a = await loadActive();
  if (!a.fbEnabled || !a.fbPageToken) return null;
  return { pageToken: a.fbPageToken, sendEndpoint: a.fbSendEndpoint };
}
export async function getFbVerifyToken(): Promise<string | undefined> {
  return (await loadActive()).fbVerifyToken ?? env.FB_VERIFY_TOKEN;
}
export async function getFbWebhookSecret(): Promise<string | undefined> {
  return (await loadActive()).fbWebhookSecret ?? env.FB_WEBHOOK_SECRET;
}
export async function getCallWebhookSecret(): Promise<string | undefined> {
  return (await loadActive()).callWebhookSecret ?? env.CALL_WEBHOOK_SECRET;
}

/** Gọi Facebook Messenger Send API. Access token gửi trong body (không để lộ trên URL). */
export async function rawSendFb(sendEndpoint: string, pageToken: string, psid: string, text: string): Promise<FbSendResult> {
  try {
    const res = await fetch(sendEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient: { id: psid }, messaging_type: 'RESPONSE', message: { text }, access_token: pageToken }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string }; message_id?: string };
    if (body.error) return { ok: false, error: body.error.message?.slice(0, 120) ?? 'fb_error' };
    return { ok: true, ...(body.message_id ? { providerMessageId: body.message_id } : {}) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 120) : 'send_failed' };
  }
}

export async function testSendFb(psid: string, text: string, actor: Actor, meta: RequestMeta): Promise<FbSendResult> {
  const cfg = await loadActiveFbConfig();
  if (!cfg) throw new ValidationError('Facebook chưa bật hoặc chưa cấu hình đủ');
  const result = await rawSendFb(cfg.sendEndpoint, cfg.pageToken, psid, text);
  await db.transaction().execute((trx) =>
    writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'INBOX_FB_TEST_SEND', entityType: 'inbox_settings',
      outcome: result.ok ? 'success' : 'failure', reason: result.ok ? 'ok' : (result.error ?? 'failed'), ipAddress: meta.ipAddress,
    }),
  );
  return result;
}
