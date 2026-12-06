import type { Transaction } from 'kysely';
import { db } from '../../db/index.js';
import type { Database } from '../../db/types.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError, ValidationError, ConflictError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import type { CreateQuoteInput, AddLineInput, UpdateQuoteInput, SetStatusInput, ListQuotesQuery } from './quote.schemas.js';

const n = (v: unknown) => Number(v ?? 0);
const dateOnly = (v: Date | string | null) => (v ? new Date(v).toISOString().slice(0, 10) : null);

export interface QuoteLineDto {
  id: string; kind: string; name: string; qty: number; unitPriceVnd: number; discountVnd: number; amountVnd: number;
}
export interface QuoteDto {
  id: string; code: string; patientId: string; patientMrn?: string; status: string;
  validUntil: string | null; note: string | null; totalVnd: number;
  convertedOrderId: string | null; convertedOrderCode: string | null;
  staffId: string | null; staffName: string | null;
  createdAt: string; lines: QuoteLineDto[];
}

const EDITABLE = new Set(['draft', 'sent', 'accepted']); // chưa convert / chưa từ chối thì còn sửa được

async function requirePatient(patientId: string): Promise<void> {
  const p = await db.selectFrom('patients').select('id').where('id', '=', patientId).where('deleted_at', 'is', null).executeTakeFirst();
  if (!p) throw new NotFoundError('Bệnh nhân');
}

async function requireStaff(trx: Transaction<Database>, staffId: string): Promise<void> {
  const u = await trx.selectFrom('users').select('id').where('id', '=', staffId).where('status', '=', 'active').executeTakeFirst();
  if (!u) throw new NotFoundError('Nhân viên');
}

export async function createQuote(input: CreateQuoteInput, actor: Actor, meta: RequestMeta): Promise<QuoteDto> {
  await requirePatient(input.patientId);
  const branch = await db.selectFrom('branches').select('id').where('is_default', '=', true).executeTakeFirst();
  return db.transaction().execute(async (trx) => {
    if (input.staffId) await requireStaff(trx, input.staffId);
    const row = await trx
      .insertInto('quotes')
      .values({
        patient_id: input.patientId,
        branch_id: branch?.id ?? null,
        note: input.note ?? null,
        valid_until: input.validUntil ? new Date(input.validUntil) : null,
        staff_id: input.staffId ?? null,
        created_by: actor.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'QUOTE_CREATE', entityType: 'quote', entityId: row.id, ipAddress: meta.ipAddress,
    });
    return loadQuote(trx, row.id);
  });
}

export async function addLine(quoteId: string, input: AddLineInput, actor: Actor, meta: RequestMeta): Promise<QuoteDto> {
  return db.transaction().execute(async (trx) => {
    const q = await lockQuote(trx, quoteId);
    if (!EDITABLE.has(q.status)) throw new ConflictError('Báo giá đã chốt/từ chối — không sửa được');

    let kind = 'other', name = input.name ?? '', unitPrice = input.unitPriceVnd ?? 0, refId: string | null = null;
    if (input.serviceId) {
      const s = await trx.selectFrom('services').select(['name', 'price_vnd']).where('id', '=', input.serviceId).where('active', '=', true).executeTakeFirst();
      if (!s) throw new NotFoundError('Dịch vụ');
      kind = 'service'; name = s.name; unitPrice = n(s.price_vnd); refId = input.serviceId;
      if (q.branch_id) {
        const bp = await trx.selectFrom('service_branch_prices').select('price_vnd')
          .where('service_id', '=', input.serviceId).where('branch_id', '=', q.branch_id).executeTakeFirst();
        if (bp) unitPrice = n(bp.price_vnd);
      }
    } else if (input.packageId) {
      const p = await trx.selectFrom('packages').select(['name', 'price_vnd']).where('id', '=', input.packageId).where('active', '=', true).executeTakeFirst();
      if (!p) throw new NotFoundError('Gói');
      kind = 'package'; name = p.name; unitPrice = n(p.price_vnd); refId = input.packageId;
    }
    const amount = input.qty * unitPrice - input.discountVnd;
    if (amount < 0) throw new ValidationError('Giảm giá vượt quá thành tiền');

    await trx.insertInto('quote_lines').values({
      quote_id: quoteId, kind, ref_id: refId, name, qty: input.qty,
      unit_price_vnd: unitPrice, discount_vnd: input.discountVnd, amount_vnd: amount,
    }).execute();
    await recompute(trx, quoteId);
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'QUOTE_LINE_ADD', entityType: 'quote', entityId: quoteId, reason: name, ipAddress: meta.ipAddress,
    });
    return loadQuote(trx, quoteId);
  });
}

export async function removeLine(quoteId: string, lineId: string, actor: Actor, meta: RequestMeta): Promise<QuoteDto> {
  return db.transaction().execute(async (trx) => {
    const q = await lockQuote(trx, quoteId);
    if (!EDITABLE.has(q.status)) throw new ConflictError('Báo giá đã chốt/từ chối — không sửa được');
    const del = await trx.deleteFrom('quote_lines').where('id', '=', lineId).where('quote_id', '=', quoteId).executeTakeFirst();
    if (!del.numDeletedRows) throw new NotFoundError('Dòng báo giá');
    await recompute(trx, quoteId);
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'QUOTE_LINE_REMOVE', entityType: 'quote', entityId: quoteId, ipAddress: meta.ipAddress,
    });
    return loadQuote(trx, quoteId);
  });
}

export async function updateQuote(quoteId: string, input: UpdateQuoteInput, actor: Actor, meta: RequestMeta): Promise<QuoteDto> {
  return db.transaction().execute(async (trx) => {
    const q = await lockQuote(trx, quoteId);
    if (q.status === 'converted') throw new ConflictError('Báo giá đã chuyển thành đơn — không sửa được');
    if (input.staffId) await requireStaff(trx, input.staffId);
    await trx.updateTable('quotes').set({
      ...(input.note !== undefined ? { note: input.note } : {}),
      ...(input.validUntil !== undefined ? { valid_until: input.validUntil ? new Date(input.validUntil) : null } : {}),
      ...(input.staffId !== undefined ? { staff_id: input.staffId } : {}),
      updated_at: new Date(),
    }).where('id', '=', quoteId).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'QUOTE_UPDATE', entityType: 'quote', entityId: quoteId, ipAddress: meta.ipAddress,
    });
    return loadQuote(trx, quoteId);
  });
}

export async function setStatus(quoteId: string, input: SetStatusInput, actor: Actor, meta: RequestMeta): Promise<QuoteDto> {
  return db.transaction().execute(async (trx) => {
    const q = await lockQuote(trx, quoteId);
    if (q.status === 'converted') throw new ConflictError('Báo giá đã chuyển thành đơn — không đổi trạng thái được');
    await trx.updateTable('quotes').set({ status: input.status, updated_at: new Date() }).where('id', '=', quoteId).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'QUOTE_STATUS', entityType: 'quote', entityId: quoteId, reason: input.status, ipAddress: meta.ipAddress,
    });
    return loadQuote(trx, quoteId);
  });
}

/**
 * Khách chốt → sinh một đơn 'unpaid' từ các dòng báo giá. Tái dùng toàn bộ luồng Thu ngân
 * (thu tiền nhiều đợt/công nợ, vật chất hoá gói khi thu đủ, hoa hồng, tích điểm). Idempotent:
 * đã convert thì trả về đơn cũ.
 */
export async function convert(quoteId: string, actor: Actor, meta: RequestMeta): Promise<{ orderId: string; orderCode: string }> {
  return db.transaction().execute(async (trx) => {
    const q = await lockQuote(trx, quoteId);
    if (q.status === 'converted' && q.converted_order_id) {
      const o = await trx.selectFrom('orders').select(['id', 'code']).where('id', '=', q.converted_order_id).executeTakeFirst();
      if (o) return { orderId: o.id, orderCode: o.code };
    }
    if (q.status === 'rejected') throw new ConflictError('Báo giá đã bị từ chối — không chuyển thành đơn');

    const lines = await trx.selectFrom('quote_lines').selectAll().where('quote_id', '=', quoteId).orderBy('created_at').execute();
    if (lines.length === 0) throw new ValidationError('Báo giá chưa có dòng nào để lên đơn');
    const total = lines.reduce((s, l) => s + n(l.amount_vnd), 0);
    if (total <= 0) throw new ValidationError('Tổng báo giá phải lớn hơn 0');

    const order = await trx
      .insertInto('orders')
      .values({
        patient_id: q.patient_id,
        branch_id: q.branch_id,
        note: q.note,
        staff_id: q.staff_id,
        status: 'unpaid',
        total_vnd: total,
        created_by: actor.id,
      })
      .returning(['id', 'code'])
      .executeTakeFirstOrThrow();

    for (const l of lines) {
      await trx.insertInto('order_lines').values({
        order_id: order.id, kind: l.kind, ref_id: l.ref_id, name: l.name, qty: l.qty,
        unit_price_vnd: l.unit_price_vnd, discount_vnd: l.discount_vnd, amount_vnd: l.amount_vnd,
      }).execute();
    }

    await trx.updateTable('quotes').set({
      status: 'converted', converted_order_id: order.id, updated_at: new Date(),
    }).where('id', '=', quoteId).execute();

    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'QUOTE_CONVERT', entityType: 'quote', entityId: quoteId, reason: order.code, ipAddress: meta.ipAddress,
    });
    return { orderId: order.id, orderCode: order.code };
  });
}

export async function deleteQuote(quoteId: string, actor: Actor, meta: RequestMeta): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const q = await lockQuote(trx, quoteId);
    if (q.status === 'converted') throw new ConflictError('Báo giá đã chuyển thành đơn — không xoá được');
    await trx.deleteFrom('quotes').where('id', '=', quoteId).execute(); // quote_lines xoá theo CASCADE
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'QUOTE_DELETE', entityType: 'quote', entityId: quoteId, reason: q.code, ipAddress: meta.ipAddress,
    });
  });
}

export async function getQuote(quoteId: string): Promise<QuoteDto> {
  return loadQuote(db, quoteId);
}

export async function listByPatient(patientId: string): Promise<QuoteDto[]> {
  const rows = await db.selectFrom('quotes').select('id').where('patient_id', '=', patientId).orderBy('created_at', 'desc').execute();
  return Promise.all(rows.map((r) => loadQuote(db, r.id)));
}

export type QuoteSummaryDto = Omit<QuoteDto, 'lines'>;

export async function listQuotes(q: ListQuotesQuery): Promise<QuoteSummaryDto[]> {
  let query = db
    .selectFrom('quotes as qt')
    .innerJoin('patients as p', 'p.id', 'qt.patient_id')
    .leftJoin('orders as o', 'o.id', 'qt.converted_order_id')
    .leftJoin('users as u', 'u.id', 'qt.staff_id')
    .select([
      'qt.id', 'qt.code', 'qt.patient_id', 'p.mrn', 'qt.status', 'qt.valid_until', 'qt.note',
      'qt.total_vnd', 'qt.converted_order_id', 'o.code as order_code', 'qt.staff_id', 'u.full_name as staff_name', 'qt.created_at',
    ]);
  if (q.status) query = query.where('qt.status', '=', q.status);
  if (q.q) query = query.where((eb) => eb.or([eb('qt.code', 'ilike', `%${q.q}%`), eb('p.mrn', 'ilike', `%${q.q}%`)]));
  const rows = await query.orderBy('qt.created_at', 'desc').limit(200).execute();
  return rows.map((r) => ({
    id: r.id, code: r.code, patientId: r.patient_id, patientMrn: r.mrn, status: r.status,
    validUntil: dateOnly(r.valid_until), note: r.note, totalVnd: n(r.total_vnd),
    convertedOrderId: r.converted_order_id, convertedOrderCode: r.order_code ?? null,
    staffId: r.staff_id, staffName: r.staff_name ?? null,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

// ── nội bộ ──
async function lockQuote(trx: Transaction<Database>, quoteId: string) {
  const q = await trx.selectFrom('quotes').selectAll().where('id', '=', quoteId).forUpdate().executeTakeFirst();
  if (!q) throw new NotFoundError('Báo giá');
  return q;
}

async function recompute(trx: Transaction<Database>, quoteId: string): Promise<void> {
  const total = n((await trx.selectFrom('quote_lines').select((eb) => eb.fn.sum<string>('amount_vnd').as('s')).where('quote_id', '=', quoteId).executeTakeFirst())?.s);
  await trx.updateTable('quotes').set({ total_vnd: total, updated_at: new Date() }).where('id', '=', quoteId).execute();
}

type Db = typeof db | Transaction<Database>;
async function loadQuote(ex: Db, quoteId: string): Promise<QuoteDto> {
  const q = await ex.selectFrom('quotes').selectAll().where('id', '=', quoteId).executeTakeFirst();
  if (!q) throw new NotFoundError('Báo giá');
  const [lines, patient, staff, order] = await Promise.all([
    ex.selectFrom('quote_lines').selectAll().where('quote_id', '=', quoteId).orderBy('created_at').execute(),
    ex.selectFrom('patients').select('mrn').where('id', '=', q.patient_id).executeTakeFirst(),
    q.staff_id ? ex.selectFrom('users').select('full_name').where('id', '=', q.staff_id).executeTakeFirst() : Promise.resolve(undefined),
    q.converted_order_id ? ex.selectFrom('orders').select('code').where('id', '=', q.converted_order_id).executeTakeFirst() : Promise.resolve(undefined),
  ]);
  return {
    id: q.id, code: q.code, patientId: q.patient_id, ...(patient ? { patientMrn: patient.mrn } : {}), status: q.status,
    validUntil: dateOnly(q.valid_until), note: q.note, totalVnd: n(q.total_vnd),
    convertedOrderId: q.converted_order_id, convertedOrderCode: order?.code ?? null,
    staffId: q.staff_id, staffName: staff?.full_name ?? null,
    createdAt: new Date(q.created_at).toISOString(),
    lines: lines.map((l) => ({ id: l.id, kind: l.kind, name: l.name, qty: l.qty, unitPriceVnd: n(l.unit_price_vnd), discountVnd: n(l.discount_vnd), amountVnd: n(l.amount_vnd) })),
  };
}
