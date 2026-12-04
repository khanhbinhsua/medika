import { sql } from 'kysely';
import { db } from '../../db/index.js';
import type { CareTrigger, CareRuleKind, SegmentCriteria } from '../../db/types.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError } from '../../middleware/errors.js';
import { loadDek } from '../../crypto/dek-store.js';
import { decryptField, zeroize } from '../../crypto/field-encryption.js';
import { DataDestroyedError } from '../../middleware/errors.js';
import { logger } from '../../config/logger.js';
import { sendNotification } from '../notification/notification.service.js';
import { evalSegmentIds } from '../marketing/marketing.service.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';

// ── DTO ───────────────────────────────────────────────────────────────────

export interface CareRuleDto {
  id: string;
  code: string;
  name: string;
  trigger: CareTrigger;
  offsetDays: number;
  cooldownDays: number;
  kind: CareRuleKind;
  message: string;
  segmentId: string | null;
  requireConsent: boolean;
  enabled: boolean;
  lastRunAt: Date | null;
  createdAt: Date;
  /** Số lượt đã gửi thành công 30 ngày gần đây (điền ở listRules). */
  sent30d?: number;
}

function toDto(r: {
  id: string;
  code: string;
  name: string;
  trigger: CareTrigger;
  offset_days: number;
  cooldown_days: number;
  kind: CareRuleKind;
  message: string;
  segment_id: string | null;
  require_consent: boolean;
  enabled: boolean;
  last_run_at: Date | null;
  created_at: Date;
}): CareRuleDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    trigger: r.trigger,
    offsetDays: r.offset_days,
    cooldownDays: r.cooldown_days,
    kind: r.kind,
    message: r.message,
    segmentId: r.segment_id,
    requireConsent: r.require_consent,
    enabled: r.enabled,
    lastRunAt: r.last_run_at,
    createdAt: r.created_at,
  };
}

// ── CRUD ────────────────────────────────────────────────────────────────────

export interface CreateRuleInput {
  name: string;
  trigger: CareTrigger;
  offsetDays?: number | undefined;
  cooldownDays?: number | undefined;
  kind?: CareRuleKind | undefined;
  message: string;
  segmentId?: string | null | undefined;
  requireConsent?: boolean | undefined;
  enabled?: boolean | undefined;
}

export async function createRule(input: CreateRuleInput, actor: Actor, meta: RequestMeta): Promise<CareRuleDto> {
  if (input.segmentId) {
    const seg = await db.selectFrom('customer_segments').select('id').where('id', '=', input.segmentId).executeTakeFirst();
    if (!seg) throw new NotFoundError('Nhóm khách hàng');
  }
  const row = await db
    .insertInto('care_automation_rules')
    .values({
      name: input.name,
      trigger: input.trigger,
      message: input.message,
      created_by: actor.id,
      ...(input.offsetDays !== undefined ? { offset_days: input.offsetDays } : {}),
      ...(input.cooldownDays !== undefined ? { cooldown_days: input.cooldownDays } : {}),
      ...(input.kind !== undefined ? { kind: input.kind } : {}),
      ...(input.segmentId !== undefined ? { segment_id: input.segmentId } : {}),
      ...(input.requireConsent !== undefined ? { require_consent: input.requireConsent } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await db.transaction().execute((trx) =>
    writeAuditLog(trx, {
      requestId: meta.requestId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'CARE_RULE_CREATE',
      entityType: 'care_automation_rule',
      entityId: row.id,
      reason: `trigger=${input.trigger}`,
      ipAddress: meta.ipAddress,
    }),
  );
  return toDto(row);
}

export interface UpdateRuleInput {
  name?: string | undefined;
  offsetDays?: number | undefined;
  cooldownDays?: number | undefined;
  kind?: CareRuleKind | undefined;
  message?: string | undefined;
  segmentId?: string | null | undefined;
  requireConsent?: boolean | undefined;
  enabled?: boolean | undefined;
}

export async function updateRule(id: string, input: UpdateRuleInput): Promise<CareRuleDto> {
  if (input.segmentId) {
    const seg = await db.selectFrom('customer_segments').select('id').where('id', '=', input.segmentId).executeTakeFirst();
    if (!seg) throw new NotFoundError('Nhóm khách hàng');
  }
  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.offsetDays !== undefined) patch.offset_days = input.offsetDays;
  if (input.cooldownDays !== undefined) patch.cooldown_days = input.cooldownDays;
  if (input.kind !== undefined) patch.kind = input.kind;
  if (input.message !== undefined) patch.message = input.message;
  if (input.segmentId !== undefined) patch.segment_id = input.segmentId;
  if (input.requireConsent !== undefined) patch.require_consent = input.requireConsent;
  if (input.enabled !== undefined) patch.enabled = input.enabled;
  patch.updated_at = new Date();

  const row = await db
    .updateTable('care_automation_rules')
    .set(patch)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst();
  if (!row) throw new NotFoundError('Luật chăm sóc');
  return toDto(row);
}

export async function deleteRule(id: string): Promise<void> {
  const res = await db.deleteFrom('care_automation_rules').where('id', '=', id).executeTakeFirst();
  if (Number(res.numDeletedRows) === 0) throw new NotFoundError('Luật chăm sóc');
}

export async function listRules(): Promise<CareRuleDto[]> {
  const rows = await db.selectFrom('care_automation_rules').selectAll().orderBy('created_at', 'desc').execute();
  if (rows.length === 0) return [];

  // Số lượt gửi thành công 30 ngày gần đây theo từng luật (1 query gộp).
  const since = new Date(Date.now() - 30 * 86_400_000);
  const counts = await db
    .selectFrom('care_automation_sends')
    .select(['rule_id', (eb) => eb.fn.countAll<string>().as('c')])
    .where('status', '=', 'sent')
    .where('sent_at', '>=', since)
    .groupBy('rule_id')
    .execute();
  const byRule = new Map(counts.map((c) => [c.rule_id, Number(c.c)]));

  return rows.map((r) => ({ ...toDto(r), sent30d: byRule.get(r.id) ?? 0 }));
}

export interface RuleActivityRow {
  patientId: string;
  mrn: string;
  status: string;
  sentAt: Date;
}

/** Hoạt động gần đây của một luật (metadata, không PHI — chỉ MRN + trạng thái). */
export async function ruleActivity(ruleId: string, limit = 30): Promise<RuleActivityRow[]> {
  const rows = await db
    .selectFrom('care_automation_sends as s')
    .innerJoin('patients as p', 'p.id', 's.patient_id')
    .select(['s.patient_id', 'p.mrn', 's.status', 's.sent_at'])
    .where('s.rule_id', '=', ruleId)
    .orderBy('s.sent_at', 'desc')
    .limit(Math.min(limit, 200))
    .execute();
  return rows.map((r) => ({ patientId: r.patient_id, mrn: r.mrn, status: r.status, sentAt: r.sent_at }));
}

// ── Xác định đối tượng theo trigger ─────────────────────────────────────────

/** Trả về patient_id khớp trigger (trừ sinh nhật — xử lý riêng vì dob mã hoá). */
async function candidateIdsSql(trigger: CareTrigger, offsetDays: number): Promise<string[]> {
  const base = db
    .selectFrom('patients as p')
    .select('p.id')
    .where('p.deleted_at', 'is', null)
    .where('p.purged_at', 'is', null)
    .where('p.status', '=', 'active');

  if (trigger === 'dormant') {
    // Đã từng khám (>=1 hoàn thành) nhưng không có lịch hẹn nào trong offsetDays gần đây.
    const rows = await base
      .where((eb) =>
        eb.exists(
          eb.selectFrom('appointments as a').select('a.id').where('a.patient_id', '=', eb.ref('p.id')).where('a.status', '=', 'completed'),
        ),
      )
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('appointments as a2')
              .select('a2.id')
              .where('a2.patient_id', '=', eb.ref('p.id'))
              .where('a2.scheduled_start', '>=', sql<Date>`now() - make_interval(days => ${offsetDays})`),
          ),
        ),
      )
      .execute();
    return rows.map((r) => r.id);
  }

  if (trigger === 'recall') {
    // Lịch hoàn thành gần nhất đã cách đây >= offsetDays, và không có lịch sắp tới đang chờ.
    const upcoming: ReadonlyArray<'scheduled' | 'confirmed' | 'checked_in' | 'in_progress'> = [
      'scheduled',
      'confirmed',
      'checked_in',
      'in_progress',
    ];
    const rows = await base
      .where((eb) =>
        eb.exists(
          eb.selectFrom('appointments as a').select('a.id').where('a.patient_id', '=', eb.ref('p.id')).where('a.status', '=', 'completed'),
        ),
      )
      // không còn lịch hoàn thành nào trong offsetDays gần đây (lần gần nhất đã đủ xa)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('appointments as a2')
              .select('a2.id')
              .where('a2.patient_id', '=', eb.ref('p.id'))
              .where('a2.status', '=', 'completed')
              .where('a2.scheduled_start', '>', sql<Date>`now() - make_interval(days => ${offsetDays})`),
          ),
        ),
      )
      // chưa có lịch hẹn sắp tới (tránh nhắc tái khám khi khách đã đặt lịch)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('appointments as a3')
              .select('a3.id')
              .where('a3.patient_id', '=', eb.ref('p.id'))
              .where('a3.status', 'in', upcoming)
              .where('a3.scheduled_start', '>', sql<Date>`now()`),
          ),
        ),
      )
      .execute();
    return rows.map((r) => r.id);
  }

  if (trigger === 'post_treatment') {
    // Có phác đồ hoàn thành cách đây >= offsetDays.
    const rows = await db
      .selectFrom('treatment_plans as t')
      .innerJoin('patients as p', 'p.id', 't.patient_id')
      .select('p.id')
      .distinct()
      .where('p.deleted_at', 'is', null)
      .where('p.purged_at', 'is', null)
      .where('p.status', '=', 'active')
      .where('t.status', '=', 'completed')
      .where('t.updated_at', '<=', sql<Date>`now() - make_interval(days => ${offsetDays})`)
      .execute();
    return rows.map((r) => r.id);
  }

  return [];
}

/** Sinh nhật: giải mã dob từng bệnh nhân (dob không rời hàm) — khớp tháng-ngày hôm nay. */
async function birthdayIds(now: Date): Promise<string[]> {
  const mmdd = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const patients = await db
    .selectFrom('patients')
    .select(['id', 'dob_enc', 'dek_id'])
    .where('deleted_at', 'is', null)
    .where('purged_at', 'is', null)
    .where('status', '=', 'active')
    .execute();

  const ids: string[] = [];
  for (const p of patients) {
    try {
      const dek = await loadDek(db, p.dek_id);
      try {
        if (decryptField(p.dob_enc, dek).slice(5, 10) === mmdd) ids.push(p.id);
      } finally {
        zeroize(dek);
      }
    } catch (err) {
      if (err instanceof DataDestroyedError) continue;
      throw err;
    }
  }
  return ids;
}

// ── Chạy luật ───────────────────────────────────────────────────────────────

export interface RuleRunResult {
  ruleId: string;
  ruleName: string;
  matched: number;
  eligible: number;
  sent: number;
  failed: number;
  skippedConsent: number;
  skippedCooldown: number;
}

function intersect(a: string[], b: Set<string>): string[] {
  return a.filter((x) => b.has(x));
}

async function runOneRule(
  rule: {
    id: string;
    name: string;
    trigger: CareTrigger;
    offset_days: number;
    cooldown_days: number;
    kind: CareRuleKind;
    message: string;
    segment_id: string | null;
    require_consent: boolean;
  },
  now: Date,
): Promise<RuleRunResult> {
  const res: RuleRunResult = {
    ruleId: rule.id,
    ruleName: rule.name,
    matched: 0,
    eligible: 0,
    sent: 0,
    failed: 0,
    skippedConsent: 0,
    skippedCooldown: 0,
  };

  let ids = rule.trigger === 'birthday' ? await birthdayIds(now) : await candidateIdsSql(rule.trigger, rule.offset_days);
  res.matched = ids.length;
  if (ids.length === 0) return res;

  // Lọc theo segment (tuỳ chọn).
  if (rule.segment_id) {
    const seg = await db.selectFrom('customer_segments').select('criteria').where('id', '=', rule.segment_id).executeTakeFirst();
    if (seg) {
      const segIds = new Set(await evalSegmentIds(seg.criteria as SegmentCriteria));
      ids = intersect(ids, segIds);
    }
  }
  if (ids.length === 0) return res;

  // Gate đồng ý nhận marketing.
  if (rule.require_consent) {
    const consented = new Set(
      (
        await db
          .selectFrom('patient_consents')
          .select('patient_id')
          .where('patient_id', 'in', ids)
          .where('consent_type', '=', 'marketing')
          .where('granted', '=', true)
          .where('revoked_at', 'is', null)
          .execute()
      ).map((r) => r.patient_id),
    );
    const before = ids.length;
    ids = ids.filter((x) => consented.has(x));
    res.skippedConsent = before - ids.length;
  }
  if (ids.length === 0) return res;

  // Chống gửi trùng: bỏ ai đã nhận luật này trong cooldown_days.
  const cutoff = new Date(now.getTime() - rule.cooldown_days * 86_400_000);
  const recent = new Set(
    (
      await db
        .selectFrom('care_automation_sends')
        .select('patient_id')
        .where('rule_id', '=', rule.id)
        .where('patient_id', 'in', ids)
        .where('sent_at', '>=', cutoff)
        .execute()
    ).map((r) => r.patient_id),
  );
  const beforeCd = ids.length;
  ids = ids.filter((x) => !recent.has(x));
  res.skippedCooldown = beforeCd - ids.length;
  res.eligible = ids.length;

  for (const patientId of ids) {
    const result = await sendNotification({
      patientId,
      kind: rule.kind,
      vars: { noi_dung: rule.message },
      relatedType: 'care_automation',
      relatedId: rule.id,
    });
    const ok = result.status === 'sent';
    if (ok) res.sent++;
    else res.failed++;
    await db
      .insertInto('care_automation_sends')
      .values({ rule_id: rule.id, patient_id: patientId, notification_id: result.id, status: ok ? 'sent' : 'failed' })
      .execute();
  }

  await db.updateTable('care_automation_rules').set({ last_run_at: now }).where('id', '=', rule.id).execute();
  return res;
}

/**
 * Chạy tất cả luật đang bật (hoặc 1 luật nếu truyền ruleId). Idempotent trong
 * phạm vi cooldown: gọi lại trong ngày sẽ bỏ qua người đã nhận. Chạy định kỳ qua
 * cron/scheduler (`npm run care:dispatch`) hoặc gọi thủ công từ trang CSKH.
 */
export async function runAutomation(opts: { ruleId?: string | undefined; now?: Date | undefined } = {}): Promise<RuleRunResult[]> {
  const now = opts.now ?? new Date();
  let q = db.selectFrom('care_automation_rules').selectAll();
  if (opts.ruleId) q = q.where('id', '=', opts.ruleId);
  else q = q.where('enabled', '=', true);
  const rules = await q.execute();

  const results: RuleRunResult[] = [];
  for (const rule of rules) {
    try {
      results.push(await runOneRule(rule, now));
    } catch (err) {
      logger.error({ err, ruleId: rule.id }, 'Chạy luật chăm sóc thất bại');
      results.push({
        ruleId: rule.id,
        ruleName: rule.name,
        matched: 0,
        eligible: 0,
        sent: 0,
        failed: 0,
        skippedConsent: 0,
        skippedCooldown: 0,
      });
    }
  }
  if (results.length > 0) {
    const totalSent = results.reduce((a, r) => a + r.sent, 0);
    logger.info({ rules: results.length, totalSent }, 'Đã chạy CSKH tự động');
  }
  return results;
}
