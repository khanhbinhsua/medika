import { db } from '../../db/index.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError, ValidationError, ForbiddenError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';

/** Chuẩn hoá IP: bỏ tiền tố IPv4-mapped (::ffff:1.2.3.4) để so khớp. */
export function normalizeIp(ip: string | undefined | null): string {
  if (!ip) return '';
  let v = ip.trim();
  if (v.startsWith('::ffff:')) v = v.slice('::ffff:'.length);
  return v;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let out = 0;
  for (const p of parts) {
    const num = Number(p);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    out = out * 256 + num;
  }
  return out >>> 0;
}

/** So khớp IP với một mục allowlist: đúng chuỗi, hoặc nằm trong dải CIDR IPv4. */
export function matchEntry(ip: string, entry: string): boolean {
  const target = normalizeIp(ip);
  const e = entry.trim();
  if (!e) return false;
  if (e === target) return true;
  if (e.includes('/')) {
    const [base, bitsRaw] = e.split('/');
    if (!base) return false;
    const bits = Number(bitsRaw);
    const baseInt = ipv4ToInt(base);
    const ipInt = ipv4ToInt(target);
    if (baseInt == null || ipInt == null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
    if (bits === 0) return true;
    const mask = bits === 32 ? 0xffffffff : (~((1 << (32 - bits)) - 1)) >>> 0;
    return (baseInt & mask) === (ipInt & mask);
  }
  return false;
}

// ── Cache ngắn hạn để không truy vấn DB mỗi request ──
interface Snapshot { enabled: boolean; entries: string[] }
let cache: Snapshot | null = null;
let cacheAt = 0;
const CACHE_MS = 15_000;

function invalidate() {
  cache = null;
}

async function snapshot(): Promise<Snapshot> {
  const now = Date.now();
  if (cache && now - cacheAt < CACHE_MS) return cache;
  const [s, rows] = await Promise.all([
    db.selectFrom('security_settings').select('ip_restriction_enabled').where('id', '=', 'default').executeTakeFirst(),
    db.selectFrom('ip_allowlist').select('value').execute(),
  ]);
  cache = { enabled: s?.ip_restriction_enabled ?? false, entries: rows.map((r) => r.value) };
  cacheAt = now;
  return cache;
}

/**
 * Chặn truy cập nhân viên từ IP ngoài danh sách khi tính năng đang bật.
 * Fail-open nếu danh sách rỗng (tránh tự khóa toàn bộ). Gọi trong middleware authenticate.
 */
export async function assertIpAllowed(ip: string | undefined): Promise<void> {
  const snap = await snapshot();
  if (!snap.enabled || snap.entries.length === 0) return;
  const ok = snap.entries.some((e) => matchEntry(ip ?? '', e));
  if (!ok) throw new ForbiddenError('Truy cập bị từ chối từ địa chỉ IP này');
}

// ── Quản trị ──

export interface IpConfigDto {
  enabled: boolean;
  yourIp: string;
  yourIpAllowed: boolean;
  entries: { id: string; value: string; label: string | null; createdAt: string }[];
}

export async function getConfig(yourIp: string): Promise<IpConfigDto> {
  const s = await db.selectFrom('security_settings').select('ip_restriction_enabled').where('id', '=', 'default').executeTakeFirst();
  const rows = await db.selectFrom('ip_allowlist').selectAll().orderBy('created_at').execute();
  const norm = normalizeIp(yourIp);
  return {
    enabled: s?.ip_restriction_enabled ?? false,
    yourIp: norm,
    yourIpAllowed: rows.some((r) => matchEntry(norm, r.value)),
    entries: rows.map((r) => ({ id: r.id, value: r.value, label: r.label, createdAt: new Date(r.created_at).toISOString() })),
  };
}

export async function addEntry(value: string, label: string | undefined, actor: Actor, meta: RequestMeta): Promise<IpConfigDto> {
  const v = value.trim();
  // Chấp nhận IPv4, CIDR IPv4, hoặc chuỗi IPv6 (so khớp đúng). Chặn chuỗi rõ ràng sai.
  const okv4 = ipv4ToInt(v.split('/')[0]!) != null;
  const okCidr = v.includes('/') && okv4;
  const okv6 = v.includes(':');
  if (!(okv4 || okCidr || okv6)) throw new ValidationError('Địa chỉ IP hoặc dải CIDR không hợp lệ');
  await db.transaction().execute(async (trx) => {
    await trx.insertInto('ip_allowlist').values({ value: v, label: label?.trim() || null, created_by: actor.id }).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'IP_ALLOWLIST_ADD', entityType: 'ip_allowlist', reason: v, ipAddress: meta.ipAddress,
    });
  });
  invalidate();
  return getConfig(meta.ipAddress ?? '');
}

export async function deleteEntry(id: string, actor: Actor, meta: RequestMeta): Promise<IpConfigDto> {
  await db.transaction().execute(async (trx) => {
    const del = await trx.deleteFrom('ip_allowlist').where('id', '=', id).executeTakeFirst();
    if (!del.numDeletedRows) throw new NotFoundError('Mục IP');
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'IP_ALLOWLIST_REMOVE', entityType: 'ip_allowlist', entityId: id, ipAddress: meta.ipAddress,
    });
  });
  invalidate();
  return getConfig(meta.ipAddress ?? '');
}

export async function setEnabled(enabled: boolean, actor: Actor, meta: RequestMeta): Promise<IpConfigDto> {
  if (enabled) {
    // Chống tự khóa: chỉ bật khi danh sách có mục VÀ IP hiện tại nằm trong danh sách.
    const rows = await db.selectFrom('ip_allowlist').select('value').execute();
    if (rows.length === 0) throw new ValidationError('Cần thêm ít nhất một IP trước khi bật giới hạn');
    const mine = normalizeIp(meta.ipAddress);
    if (!rows.some((r) => matchEntry(mine, r.value))) {
      throw new ValidationError(`IP hiện tại của bạn (${mine}) chưa nằm trong danh sách — thêm trước khi bật để tránh tự khóa`);
    }
  }
  await db.transaction().execute(async (trx) => {
    await trx.updateTable('security_settings').set({ ip_restriction_enabled: enabled, updated_at: new Date() }).where('id', '=', 'default').execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: enabled ? 'IP_RESTRICTION_ENABLE' : 'IP_RESTRICTION_DISABLE', entityType: 'security_settings', ipAddress: meta.ipAddress,
    });
  });
  invalidate();
  return getConfig(meta.ipAddress ?? '');
}
