import type { Transaction } from 'kysely';
import { db } from '../../db/index.js';
import type { Database } from '../../db/types.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { toCsv } from '../report/report.service.js';
import type { SetRatesInput, ListEntriesQuery, ReportQuery } from './commission.schemas.js';

const n = (v: unknown) => Number(v ?? 0);

export interface StaffDto { id: string; fullName: string; role: string }
export interface RateDto extends StaffDto { ratePct: number }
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
    .select(['u.id', 'u.full_name as fullName', 'r.name as role', 'cr.rate_pct'])
    .where('u.status', '=', 'active').orderBy('u.full_name').execute();
  return rows.map((r) => ({ id: r.id, fullName: r.fullName, role: r.role, ratePct: n(r.rate_pct) }));
}

export async function setRates(input: SetRatesInput, actor: Actor, meta: RequestMeta): Promise<RateDto[]> {
  await db.transaction().execute(async (trx) => {
    for (const r of input.rates) {
      await trx.insertInto('commission_rates')
        .values({ user_id: r.userId, rate_pct: r.ratePct })
        .onConflict((oc) => oc.column('user_id').doUpdateSet({ rate_pct: r.ratePct, updated_at: new Date() }))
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
  const rate = await trx.selectFrom('commission_rates').select('rate_pct').where('user_id', '=', order.staffId).executeTakeFirst();
  const pct = n(rate?.rate_pct);
  if (pct <= 0) return;
  const amount = Math.floor((netVnd * pct) / 100);
  if (amount <= 0) return;
  await trx.insertInto('commission_entries').values({
    kind: 'sale', order_id: order.orderId, patient_id: order.patientId, earner_user_id: order.staffId,
    base_vnd: netVnd, rate_pct: pct, amount_vnd: amount, created_by: createdBy,
  }).execute();
}

function entryRow() {
  return db.selectFrom('commission_entries as e')
    .leftJoin('users as u', 'u.id', 'e.earner_user_id')
    .leftJoin('orders as o', 'o.id', 'e.order_id')
    .select([
      'e.id', 'e.kind', 'e.order_id', 'o.code as order_code',
      'e.earner_user_id', 'e.earner_referrer_id', 'u.full_name as user_name',
      'e.base_vnd', 'e.rate_pct', 'e.amount_vnd', 'e.status', 'e.note', 'e.created_at', 'e.paid_at',
    ]);
}

type EntryRowResult = {
  id: string; kind: string; order_id: string | null; order_code: string | null;
  earner_user_id: string | null; earner_referrer_id: string | null; user_name: string | null; referrer_name?: string | null;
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
