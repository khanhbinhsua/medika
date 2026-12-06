import { db } from '../../db/index.js';
import { env } from '../../config/env.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { ValidationError } from '../../middleware/errors.js';
import { generateDek, wrapDek, unwrapDek, encryptBuffer, decryptBuffer, zeroize } from '../../crypto/field-encryption.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';

export interface SmsSettingsDto {
  enabled: boolean;
  provider: 'esms';
  brandname: string | null;
  hasCredentials: boolean;
  updatedAt: string | null;
}

export interface SmsSendResult {
  ok: boolean;
  providerMessageId?: string | undefined;
  error?: string | undefined;
}

export interface ActiveSmsConfig {
  brandname: string;
  apiKey: string;
  secretKey: string;
}

export async function getSmsSettings(): Promise<SmsSettingsDto> {
  const r = await db.selectFrom('sms_settings').selectAll().where('id', '=', 'default').executeTakeFirst();
  if (!r) return { enabled: false, provider: 'esms', brandname: null, hasCredentials: false, updatedAt: null };
  return {
    enabled: r.enabled,
    provider: r.provider,
    brandname: r.brandname,
    hasCredentials: r.api_key_enc != null && r.secret_key_enc != null,
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function saveSmsSettings(
  input: { enabled: boolean; brandname?: string | undefined; apiKey?: string | undefined; secretKey?: string | undefined },
  actor: Actor,
  meta: RequestMeta,
): Promise<SmsSettingsDto> {
  const current = await db.selectFrom('sms_settings').selectAll().where('id', '=', 'default').executeTakeFirst();
  const hasExisting = current?.api_key_enc != null && current?.secret_key_enc != null;

  const patch: Record<string, unknown> = { enabled: input.enabled, updated_at: new Date() };
  if (input.brandname !== undefined) patch.brandname = input.brandname.trim() || null;

  // Chỉ cập nhật khoá khi người dùng nhập cả hai (không gửi = giữ nguyên khoá cũ).
  if (input.apiKey && input.secretKey) {
    const dek = generateDek();
    try {
      patch.api_key_enc = encryptBuffer(Buffer.from(input.apiKey, 'utf8'), dek);
      patch.secret_key_enc = encryptBuffer(Buffer.from(input.secretKey, 'utf8'), dek);
      const { wrapped, kekReference } = await wrapDek(dek);
      patch.dek_wrapped = wrapped;
      patch.kek_reference = kekReference;
    } finally {
      zeroize(dek);
    }
  } else if ((input.apiKey && !input.secretKey) || (!input.apiKey && input.secretKey)) {
    throw new ValidationError('Cần nhập cả ApiKey và SecretKey');
  }

  const willHaveCreds = input.apiKey && input.secretKey ? true : hasExisting;
  if (input.enabled && !willHaveCreds) throw new ValidationError('Cần cấu hình ApiKey/SecretKey trước khi bật cổng SMS');
  if (input.enabled && !(input.brandname?.trim() || current?.brandname)) throw new ValidationError('Cần nhập Brandname trước khi bật');

  await db.transaction().execute(async (trx) => {
    await trx.updateTable('sms_settings').set(patch).where('id', '=', 'default').execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'SMS_SETTINGS_SAVE', entityType: 'sms_settings',
      reason: input.enabled ? 'bật' : 'tắt', ipAddress: meta.ipAddress,
    });
  });
  invalidate();
  return getSmsSettings();
}

// ── Cấu hình đang hoạt động cho provider (cache ngắn) ──
let cache: ActiveSmsConfig | null | undefined;
let cacheAt = 0;
const CACHE_MS = 15_000;
function invalidate() { cache = undefined; }

export async function loadActiveSmsConfig(): Promise<ActiveSmsConfig | null> {
  const now = Date.now();
  if (cache !== undefined && now - cacheAt < CACHE_MS) return cache;
  const r = await db.selectFrom('sms_settings').selectAll().where('id', '=', 'default').executeTakeFirst();
  cacheAt = now;
  if (!r || !r.enabled || !r.brandname || !r.api_key_enc || !r.secret_key_enc || !r.dek_wrapped) {
    cache = null;
    return null;
  }
  const dek = await unwrapDek(r.dek_wrapped);
  try {
    cache = {
      brandname: r.brandname,
      apiKey: decryptBuffer(r.api_key_enc, dek).toString('utf8'),
      secretKey: decryptBuffer(r.secret_key_enc, dek).toString('utf8'),
    };
  } finally {
    zeroize(dek);
  }
  return cache;
}

/** Gửi SMS brandname qua eSMS.vn (SmsType=2). Trả kết quả ok/lỗi (mã lỗi KHÔNG chứa PHI). */
export async function sendViaEsms(cfg: ActiveSmsConfig, to: string, body: string): Promise<SmsSendResult> {
  try {
    const res = await fetch(env.ESMS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ApiKey: cfg.apiKey,
        SecretKey: cfg.secretKey,
        Brandname: cfg.brandname,
        Phone: to,
        Content: body,
        SmsType: '2',
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { CodeResult?: string; SMSID?: string };
    if (!res.ok) return { ok: false, error: `http_${res.status}` };
    if (json.CodeResult !== '100') return { ok: false, error: `esms_${json.CodeResult ?? 'unknown'}` };
    return { ok: true, providerMessageId: json.SMSID };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message.slice(0, 120) : 'unknown_error' };
  }
}

export async function testSend(phone: string, content: string, actor: Actor, meta: RequestMeta): Promise<SmsSendResult> {
  const cfg = await loadActiveSmsConfig();
  if (!cfg) throw new ValidationError('Cổng SMS chưa bật hoặc chưa cấu hình đủ');
  const result = await sendViaEsms(cfg, phone, content);
  await db.transaction().execute((trx) =>
    writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'SMS_TEST_SEND', entityType: 'sms_settings',
      outcome: result.ok ? 'success' : 'failure',
      reason: result.ok ? 'ok' : (result.error ?? 'failed'), ipAddress: meta.ipAddress,
    }),
  );
  return result;
}
