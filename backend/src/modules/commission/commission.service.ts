import type { Transaction } from 'kysely';
import { db } from '../../db/index.js';
import type { Database, CommissionMethod } from '../../db/types.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError, ValidationError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { toCsv } from '../report/report.service.js';
import { creditReferral } from '../wallet/wallet.service.js';
import type { SetRatesInput, ListEntriesQuery, ReportQuery, SetReferrerInput, ReferrerInput, SettingsInput } from './commission.schemas.js';

type Db = typeof db | Transaction<Database>;
const n = (v: unknown) => Number(v ?? 0);

export interface StaffDto { id: string; fullName: string; role: string }
export interface RateDto extends StaffDto { ratePct: number; method: CommissionMethod; perCaseVnd: number }

export const COMMISSION_METHOD_VI: Record<CommissionMethod, string> = {
  revenue: '% doanh thu',
  per_case: 'Số tiền/đơn',
  revenue_first: '% doanh thu đơn đầu',
};
export interface EntryDto {
  id: string; kind: string; orderId: string | null; orderCode: string | null;
  earnerUserId: string | null; earnerReferrerId: string | null; earnerName: string | null;
  baseVnd: number; ratePct: number; amountVnd: number; status: string; note: string | null; createdAt: string; paidAt: string | null;
}

/** Danh sách nhân viên đang hoạt động (ô chọn 'nhân viên phụ trách' + cấu hình mức). */
export async function listStaff(): Promise<StaffDto[]> {
  const rows = await db.selectFrom('users as u').innerJoin('roles as r', 'r.id', 'u.role_id')
    .select(['u.id', 'u.full_name as fullName', 'r.name as role'])
    .where('u.status', '=', 'active').orderBy('u.full_name').execute();
  return rows;
}

export async function listRates(): Promise<RateDto[]> {
  const rows = await db.selectFrom('users as u').innerJoin('roles as r', 'r.id', 'u.role_id')
    .leftJoin('commission_rates as cr', 'cr.user_id', 'u.id')
    .select(['u.id', 'u.full_name as fullName', 'r.name as role', 'cr.rate_pct', 'cr.method', 'cr.per_case_vnd'])
    .where('u.status', '=', 'active').orderBy('u.full_name').execute();
  return rows.map((r) => ({
    id: r.id, fullName: r.fullName, role: r.role,
    ratePct: n(r.rate_pct), method: (r.method ?? 'revenue') as CommissionMethod, perCaseVnd: n(r.per_case_vnd),
  }));
}

export async function setRates(input: SetRatesInput, actor: Actor, meta: RequestMeta): Promise<RateDto[]> {
  await db.transaction().execute(async (trx) => {
    for (const r of input.rates) {
      const method = r.method ?? 'revenue';
      const perCase = r.perCaseVnd ?? 0;
      await trx.insertInto('commission_rates')
        .values({ user_id: r.userId, rate_pct: r.ratePct, method, per_case_vnd: perCase })
        .onConflict((oc) => oc.column('user_id').doUpdateSet({ rate_pct: r.ratePct, method, per_case_vnd: perCase, updated_at: new Date() }))
        .execute();
    }
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'COMMISSION_RATES_SET', entityType: 'commission', reason: `${input.rates.length} mức`, ipAddress: meta.ipAddress,
    });
  });
  return listRates();
}

/**
 * Ghi hoa hồng bán hàng khi đơn thu đủ — gọi trong takePayment (nhánh becamePaid).
 * HH = floor(doanh thu ròng × mức%/100) cho nhân viên phụ trách. Idempotent theo đơn.
 */
export async function commissionOnPaid(
  trx: Transaction<Database>,
  order: { orderId: string; staffId: string | null; patientId: string },
  netVnd: number,
  createdBy: string,
): Promise<void> {
  if (!order.staffId) return;
  const existing = await trx.selectFrom('commission_entries').select('id').where('order_id', '=', order.orderId).where('kind', '=', 'sale').executeTakeFirst();
  if (existing) return;
  const rate = await trx.selectFrom('commission_rates').select(['rate_pct', 'method', 'per_case_vnd']).where('user_id', '=', order.staffId).executeTakeFirst();
  if (!rate) return;
  const method = (rate.method ?? 'revenue') as CommissionMethod;
  const pct = n(rate.rate_pct);

  let amount = 0;
  let baseForRecord = netVnd;
  let ratePctForRecord = pct;

  if (method === 'per_case') {
    amount = n(rate.per_case_vnd);
    baseForRecord = netVnd;
    ratePctForRecord = 0;
  } else if (method === 'revenue_first') {
    // Doanh thu ngày đầu: chỉ tính cho đơn ĐẦU TIÊN của khách (chưa có đơn nào khác đã thu đủ).
    const priorPaid = await trx.selectFrom('orders').select('id')
      .where('patient_id', '=', order.patientId).where('status', '=', 'paid').where('id', '!=', order.orderId)
      .executeTakeFirst();
    if (priorPaid) return;
    if (pct <= 0) return;
    amount = Math.floor((netVnd * pct) / 100);
  } else {
    if (pct <= 0) return;
    amount = Math.floor((netVnd * pct) / 100);
  }
  if (amount <= 0) return;

  await trx.insertInto('commission_entries').values({
    kind: 'sale', order_id: order.orderId, patient_id: order.patientId, earner_user_id: order.staffId,
    base_vnd: baseForRecord, rate_pct: ratePctForRecord, amount_vnd: amount, created_by: createdBy,
  }).execute();
}

function entryRow() {
  return db.selectFrom('commission_entries as e')
    .leftJoin('users as u', 'u.id', 'e.earner_user_id')
    .leftJoin('referrers as rf', 'rf.id', 'e.earner_referrer_id')
    .leftJoin('orders as o', 'o.id', 'e.order_id')
    .select([
      'e.id', 'e.kind', 'e.order_id', 'o.code as order_code',
      'e.earner_user_id', 'e.earner_referrer_id', 'u.full_name as user_name', 'rf.name as referrer_name',
      'e.base_vnd', 'e.rate_pct', 'e.amount_vnd', 'e.status', 'e.note', 'e.created_at', 'e.paid_at',
    ]);
}

type EntryRowResult = {
  id: string; kind: string; order_id: string | null; order_code: string | null;
  earner_user_id: string | null; earner_referrer_id: string | null; user_name: string | null; referrer_name: string | null;
  base_vnd: unknown; rate_pct: unknown; amount_vnd: unknown; status: string; note: string | null; created_at: Date | string; paid_at: Date | string | null;
};

function toEntryDto(e: EntryRowResult): EntryDto {
  return {
    id: e.id, kind: e.kind, orderId: e.order_id, orderCode: e.order_code,
    earnerUserId: e.earner_user_id, earnerReferrerId: e.earner_referrer_id,
    earnerName: e.user_name ?? e.referrer_name ?? null,
    baseVnd: n(e.base_vnd), ratePct: n(e.rate_pct), amountVnd: n(e.amount_vnd),
    status: e.status, note: e.note, createdAt: new Date(e.created_at).toISOString(), paidAt: e.paid_at ? new Date(e.paid_at).toISOString() : null,
  };
}

export async function listEntries(q: ListEntriesQuery): Promise<EntryDto[]> {
  let query = entryRow();
  if (q.from) query = query.where('e.created_at', '>=', new Date(`${q.from}T00:00:00`));
  if (q.to) query = query.where('e.created_at', '<=', new Date(`${q.to}T23:59:59.999`));
  if (q.status) query = query.where('e.status', '=', q.status);
  const rows = await query.orderBy('e.created_at', 'desc').limit(500).execute();
  return rows.map(toEntryDto);
}

export async function markPaid(id: string, actor: Actor, meta: RequestMeta): Promise<EntryDto> {
  await db.transaction().execute(async (trx) => {
    const row = await trx.updateTable('commission_entries').set({ status: 'paid', paid_at: new Date() })
      .where('id', '=', id).where('status', '=', 'pending').returning('id').executeTakeFirst();
    if (!row) throw new NotFoundError('Khoản hoa hồng (hoặc đã chi)');
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'COMMISSION_MARK_PAID', entityType: 'commission', entityId: id, ipAddress: meta.ipAddress,
    });
  });
  const e = await entryRow().where('e.id', '=', id).executeTakeFirstOrThrow();
  return toEntryDto(e);
}

export interface ReportRowDto {
  earnerKey: string; earnerName: string; kind: string; pendingVnd: number; paidVnd: number; totalVnd: number; count: number;
}

/** Báo cáo hoa hồng theo người nhận trong kỳ (gộp nhân viên + CTV). */
export async function report(q: ReportQuery): Promise<ReportRowDto[]> {
  const entries = await listEntries({ from: q.from, to: q.to });
  const map = new Map<string, ReportRowDto>();
  for (const e of entries) {
    const key = `${e.kind}:${e.earnerUserId ?? e.earnerReferrerId ?? 'none'}`;
    let row = map.get(key);
    if (!row) {
      row = { earnerKey: key, earnerName: e.earnerName ?? '(không rõ)', kind: e.kind, pendingVnd: 0, paidVnd: 0, totalVnd: 0, count: 0 };
      map.set(key, row);
    }
    if (e.status === 'paid') row.paidVnd += e.amountVnd; else row.pendingVnd += e.amountVnd;
    row.totalVnd += e.amountVnd;
    row.count += 1;
  }
  return [...map.values()].sort((a, b) => b.totalVnd - a.totalVnd);
}

export async function reportCsv(q: ReportQuery): Promise<string> {
  const rows = await report(q);
  const kindVi: Record<string, string> = { sale: 'Bán hàng', referral: 'Giới thiệu' };
  return toCsv(
    ['Người nhận', 'Loại', 'Chờ chi (VND)', 'Đã chi (VND)', 'Tổng (VND)', 'Số khoản'],
    rows.map((r) => [r.earnerName, kindVi[r.kind] ?? r.kind, r.pendingVnd, r.paidVnd, r.totalVnd, r.count]),
  );
}

export interface StaffKpiDto {
  staffId: string; staffName: string; ordersAssigned: number; ordersPaid: number;
  closeRatePct: number; revenueVnd: number; commissionVnd: number;
}

/** KPI nhân viên bán hàng trong kỳ: tỉ lệ chốt (đơn thu đủ / đơn phụ trách), doanh thu, hoa hồng. */
export async function staffKpi(q: ReportQuery): Promise<StaffKpiDto[]> {
  const from = new Date(`${q.from}T00:00:00`);
  const to = new Date(`${q.to}T23:59:59.999`);
  const orders = await db.selectFrom('orders as o').innerJoin('users as u', 'u.id', 'o.staff_id')
    .select(['o.staff_id', 'u.full_name as staff_name', 'o.status', 'o.total_vnd'])
    .where('o.staff_id', 'is not', null).where('o.created_at', '>=', from).where('o.created_at', '<=', to).execute();
  const comm = await db.selectFrom('commission_entries')
    .select(['earner_user_id', (eb) => eb.fn.sum<string>('amount_vnd').as('s')])
    .where('kind', '=', 'sale').where('created_at', '>=', from).where('created_at', '<=', to)
    .where('earner_user_id', 'is not', null).groupBy('earner_user_id').execute();
  const commBy = new Map(comm.map((c) => [c.earner_user_id, n(c.s)]));

  const map = new Map<string, StaffKpiDto>();
  for (const o of orders) {
    const id = o.staff_id!;
    let row = map.get(id);
    if (!row) {
      row = { staffId: id, staffName: o.staff_name, ordersAssigned: 0, ordersPaid: 0, closeRatePct: 0, revenueVnd: 0, commissionVnd: commBy.get(id) ?? 0 };
      map.set(id, row);
    }
    row.ordersAssigned += 1;
    if (o.status === 'paid') { row.ordersPaid += 1; row.revenueVnd += n(o.total_vnd); }
  }
  const rows = [...map.values()];
  for (const r of rows) r.closeRatePct = r.ordersAssigned > 0 ? Math.round((r.ordersPaid / r.ordersAssigned) * 1000) / 10 : 0;
  return rows.sort((a, b) => b.revenueVnd - a.revenueVnd);
}

// ── Nhóm C #2 — Người giới thiệu ──────────────────────────────────────────

export interface SettingsDto { referralRatePct: number }
export async function getSettings(ex: Db = db): Promise<SettingsDto> {
  const s = await ex.selectFrom('commission_settings').select('referral_rate_pct').where('id', '=', 'default').executeTakeFirst();
  return { referralRatePct: n(s?.referral_rate_pct) };
}
export async function setSettings(input: SettingsInput, actor: Actor, meta: RequestMeta): Promise<SettingsDto> {
  await db.transaction().execute(async (trx) => {
    await trx.updateTable('commission_settings').set({ referral_rate_pct: input.referralRatePct, updated_at: new Date() }).where('id', '=', 'default').execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'COMMISSION_SETTINGS_SET', entityType: 'commission', reason: `referral ${input.referralRatePct}%`, ipAddress: meta.ipAddress,
    });
  });
  return getSettings();
}

export interface ReferrerDto { id: string; name: string; phone: string | null; note: string | null; active: boolean; createdAt: string }
const toReferrer = (r: { id: string; name: string; phone: string | null; note: string | null; active: boolean; created_at: Date | string }): ReferrerDto =>
  ({ id: r.id, name: r.name, phone: r.phone, note: r.note, active: r.active, createdAt: new Date(r.created_at).toISOString() });

export async function listReferrers(includeInactive = false): Promise<ReferrerDto[]> {
  let q = db.selectFrom('referrers').selectAll().orderBy('name');
  if (!includeInactive) q = q.where('active', '=', true);
  return (await q.execute()).map(toReferrer);
}
export async function createReferrer(input: ReferrerInput, actor: Actor, meta: RequestMeta): Promise<ReferrerDto> {
  const row = await db.transaction().execute(async (trx) => {
    const r = await trx.insertInto('referrers').values({ name: input.name, phone: input.phone ?? null, note: input.note ?? null, created_by: actor.id }).returningAll().executeTakeFirstOrThrow();
    await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'REFERRER_CREATE', entityType: 'referrer', entityId: r.id, reason: input.name, ipAddress: meta.ipAddress });
    return r;
  });
  return toReferrer(row);
}
export async function updateReferrer(id: string, input: ReferrerInput, actor: Actor, meta: RequestMeta): Promise<ReferrerDto> {
  const row = await db.transaction().execute(async (trx) => {
    const r = await trx.updateTable('referrers').set({ name: input.name, phone: input.phone ?? null, note: input.note ?? null, ...(input.active === undefined ? {} : { active: input.active }) }).where('id', '=', id).returningAll().executeTakeFirst();
    if (!r) throw new NotFoundError('CTV');
    await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'REFERRER_UPDATE', entityType: 'referrer', entityId: id, ipAddress: meta.ipAddress });
    return r;
  });
  return toReferrer(row);
}

export interface PatientReferralDto { kind: string; referrerPatientId: string | null; referrerId: string | null; referrerName: string | null; rewardedAt: string | null }
export async function getReferral(patientId: string): Promise<PatientReferralDto | null> {
  const r = await db.selectFrom('patient_referrals').selectAll().where('patient_id', '=', patientId).executeTakeFirst();
  if (!r) return null;
  let name: string | null = null;
  if (r.referrer_kind === 'external' && r.referrer_id) {
    name = (await db.selectFrom('referrers').select('name').where('id', '=', r.referrer_id).executeTakeFirst())?.name ?? null;
  } else if (r.referrer_kind === 'patient' && r.referrer_patient_id) {
    // Dùng MRN (không phải PHI) để hiển thị, tránh giải mã tên khách giới thiệu.
    const mrn = (await db.selectFrom('patients').select('mrn').where('id', '=', r.referrer_patient_id).executeTakeFirst())?.mrn;
    name = mrn ? `Khách ${mrn}` : null;
  }
  return { kind: r.referrer_kind, referrerPatientId: r.referrer_patient_id, referrerId: r.referrer_id, referrerName: name, rewardedAt: r.rewarded_at ? new Date(r.rewarded_at).toISOString() : null };
}
export async function setReferral(patientId: string, input: SetReferrerInput, actor: Actor, meta: RequestMeta): Promise<PatientReferralDto | null> {
  await db.transaction().execute(async (trx) => {
    const p = await trx.selectFrom('patients').select('id').where('id', '=', patientId).where('deleted_at', 'is', null).executeTakeFirst();
    if (!p) throw new NotFoundError('Bệnh nhân');
    if (input.kind === 'patient') {
      if (input.referrerPatientId === patientId) throw new ValidationError('Không thể tự giới thiệu chính mình');
      const rp = await trx.selectFrom('patients').select('id').where('id', '=', input.referrerPatientId!).where('deleted_at', 'is', null).executeTakeFirst();
      if (!rp) throw new NotFoundError('Khách giới thiệu');
    } else {
      const rf = await trx.selectFrom('referrers').select('id').where('id', '=', input.referrerId!).executeTakeFirst();
      if (!rf) throw new NotFoundError('CTV');
    }
    await trx.insertInto('patient_referrals').values({
      patient_id: patientId, referrer_kind: input.kind,
      referrer_patient_id: input.kind === 'patient' ? input.referrerPatientId! : null,
      referrer_id: input.kind === 'external' ? input.referrerId! : null,
      created_by: actor.id,
    }).onConflict((oc) => oc.column('patient_id').doUpdateSet({
      referrer_kind: input.kind,
      referrer_patient_id: input.kind === 'patient' ? input.referrerPatientId! : null,
      referrer_id: input.kind === 'external' ? input.referrerId! : null,
    })).execute();
    await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'PATIENT_REFERRAL_SET', entityType: 'patient', entityId: patientId, reason: input.kind, ipAddress: meta.ipAddress });
  });
  return getReferral(patientId);
}
export async function clearReferral(patientId: string, actor: Actor, meta: RequestMeta): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const del = await trx.deleteFrom('patient_referrals').where('patient_id', '=', patientId).executeTakeFirst();
    if (del.numDeletedRows) {
      await writeAuditLog(trx, { requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email, action: 'PATIENT_REFERRAL_CLEAR', entityType: 'patient', entityId: patientId, ipAddress: meta.ipAddress });
    }
  });
}

/**
 * Thưởng người giới thiệu khi người được giới thiệu thanh toán đủ ĐƠN ĐẦU TIÊN.
 * Gọi trong takePayment (becamePaid). Khách → cộng ví; CTV → ghi sổ hoa hồng. Idempotent qua rewarded_at.
 */
export async function referralOnPaid(trx: Transaction<Database>, orderId: string, patientId: string, netVnd: number, createdBy: string): Promise<void> {
  const ref = await trx.selectFrom('patient_referrals').selectAll().where('patient_id', '=', patientId).where('rewarded_at', 'is', null).executeTakeFirst();
  if (!ref) return;
  const { referralRatePct } = await getSettings(trx);
  const reward = Math.floor((netVnd * referralRatePct) / 100);
  // Luôn đánh dấu đã xét (kể cả reward = 0) để không lặp ở đơn sau.
  await trx.updateTable('patient_referrals').set({ rewarded_at: new Date() }).where('patient_id', '=', patientId).execute();
  if (reward <= 0) return;
  if (ref.referrer_kind === 'patient' && ref.referrer_patient_id) {
    await creditReferral(trx, ref.referrer_patient_id, reward, 'Thưởng giới thiệu khách', createdBy);
  } else if (ref.referrer_kind === 'external' && ref.referrer_id) {
    await trx.insertInto('commission_entries').values({
      kind: 'referral', order_id: orderId, patient_id: patientId, earner_referrer_id: ref.referrer_id,
      base_vnd: netVnd, rate_pct: referralRatePct, amount_vnd: reward, created_by: createdBy,
    }).execute();
  }
}
