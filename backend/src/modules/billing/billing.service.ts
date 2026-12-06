import type { Transaction } from 'kysely';
import { db } from '../../db/index.js';
import type { Database } from '../../db/types.js';
import { writeAuditLog, writePhiAccessLog } from '../../audit/audit-logger.js';
import { NotFoundError, ValidationError, ConflictError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import type { CreateOrderInput, AddLineInput, TakePaymentInput, ListOrdersQuery } from './billing.schemas.js';
import { toCsv } from '../report/report.service.js';
import { balance as loyaltyBalance, getSettings as loyaltyGetSettings, earnOnPaid } from '../loyalty/loyalty.service.js';
import { spendFromWallet } from '../wallet/wallet.service.js';
import { commissionOnPaid, referralOnPaid } from '../commission/commission.service.js';

type Db = typeof db | Transaction<Database>;
const n = (v: unknown) => Number(v ?? 0);

export interface CatalogDto {
  services: { id: string; name: string; category: string | null; priceVnd: number }[];
  packages: { id: string; name: string; unit: string; qty: number; priceVnd: number; validityDays: number | null }[];
}
export interface OrderLineDto {
  id: string; kind: string; name: string; qty: number; unitPriceVnd: number; discountVnd: number; amountVnd: number;
}
export interface PaymentDto {
  id: string; method: string; amountVnd: number; paidAt: string;
}
export interface OrderAdjustmentDto {
  id: string; kind: string; code: string | null; amountVnd: number;
}
export interface OrderDto {
  id: string; code: string; patientId: string; patientMrn?: string; status: string;
  subtotalVnd: number; totalVnd: number; paidVnd: number; remainingVnd: number; note: string | null; createdAt: string;
  staffId: string | null; staffName: string | null;
  lines: OrderLineDto[]; payments: PaymentDto[]; adjustments: OrderAdjustmentDto[];
}

export async function getCatalog(branchId?: string): Promise<CatalogDto> {
  const [services, packages] = await Promise.all([
    db.selectFrom('services').select(['id', 'name', 'category', 'price_vnd']).where('active', '=', true).orderBy('name').execute(),
    db.selectFrom('packages').select(['id', 'name', 'unit', 'qty', 'price_vnd', 'validity_days']).where('active', '=', true).orderBy('name').execute(),
  ]);
  // Giá dịch vụ theo chi nhánh (#15): đè giá gốc nếu chi nhánh có cấu hình riêng.
  let overrides = new Map<string, number>();
  if (branchId) {
    const ov = await db.selectFrom('service_branch_prices').select(['service_id', 'price_vnd']).where('branch_id', '=', branchId).execute();
    overrides = new Map(ov.map((o) => [o.service_id, n(o.price_vnd)]));
  }
  return {
    services: services.map((s) => ({ id: s.id, name: s.name, category: s.category, priceVnd: overrides.get(s.id) ?? n(s.price_vnd) })),
    packages: packages.map((p) => ({ id: p.id, name: p.name, unit: p.unit, qty: p.qty, priceVnd: n(p.price_vnd), validityDays: p.validity_days })),
  };
}

async function requirePatient(patientId: string): Promise<void> {
  const p = await db.selectFrom('patients').select('id').where('id', '=', patientId).where('deleted_at', 'is', null).executeTakeFirst();
  if (!p) throw new NotFoundError('Bệnh nhân');
}

export async function createOrder(input: CreateOrderInput, actor: Actor, meta: RequestMeta): Promise<OrderDto> {
  await requirePatient(input.patientId);
  const branch = await db.selectFrom('branches').select('id').where('is_default', '=', true).executeTakeFirst();
  return db.transaction().execute(async (trx) => {
    const row = await trx
      .insertInto('orders')
      .values({
        patient_id: input.patientId,
        branch_id: input.branchId ?? branch?.id ?? null,
        note: input.note ?? null,
        created_by: actor.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'ORDER_CREATE', entityType: 'order', entityId: row.id, ipAddress: meta.ipAddress,
    });
    return loadOrder(trx, row.id);
  });
}

export async function addLine(orderId: string, input: AddLineInput, actor: Actor, meta: RequestMeta): Promise<OrderDto> {
  return db.transaction().execute(async (trx) => {
    const order = await lockOrder(trx, orderId);
    if (order.status === 'cancelled' || order.status === 'paid') {
      throw new ConflictError('Đơn đã chốt/huỷ, không thể thêm dòng');
    }

    let kind = 'other', name = input.name ?? '', unitPrice = input.unitPriceVnd ?? 0, refId: string | null = null;
    if (input.serviceId) {
      const s = await trx.selectFrom('services').select(['name', 'price_vnd']).where('id', '=', input.serviceId).where('active', '=', true).executeTakeFirst();
      if (!s) throw new NotFoundError('Dịch vụ');
      kind = 'service'; name = s.name; unitPrice = n(s.price_vnd); refId = input.serviceId;
      // Giá theo chi nhánh của đơn (nếu có đè giá).
      const o = await trx.selectFrom('orders').select('branch_id').where('id', '=', orderId).executeTakeFirst();
      if (o?.branch_id) {
        const bp = await trx.selectFrom('service_branch_prices').select('price_vnd')
          .where('service_id', '=', input.serviceId).where('branch_id', '=', o.branch_id).executeTakeFirst();
        if (bp) unitPrice = n(bp.price_vnd);
      }
    } else if (input.packageId) {
      const p = await trx.selectFrom('packages').select(['name', 'price_vnd']).where('id', '=', input.packageId).where('active', '=', true).executeTakeFirst();
      if (!p) throw new NotFoundError('Gói');
      kind = 'package'; name = p.name; unitPrice = n(p.price_vnd); refId = input.packageId;
    }
    const amount = input.qty * unitPrice - input.discountVnd;
    if (amount < 0) throw new ValidationError('Giảm giá vượt quá thành tiền');

    await trx.insertInto('order_lines').values({
      order_id: orderId, kind, ref_id: refId, name, qty: input.qty,
      unit_price_vnd: unitPrice, discount_vnd: input.discountVnd, amount_vnd: amount,
    }).execute();

    await recompute(trx, orderId);
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'ORDER_LINE_ADD', entityType: 'order', entityId: orderId, reason: name, ipAddress: meta.ipAddress,
    });
    return loadOrder(trx, orderId);
  });
}

export async function removeLine(orderId: string, lineId: string, actor: Actor, meta: RequestMeta): Promise<OrderDto> {
  return db.transaction().execute(async (trx) => {
    const order = await lockOrder(trx, orderId);
    if (order.status === 'paid' || order.status === 'cancelled') throw new ConflictError('Đơn đã chốt/huỷ');
    const del = await trx.deleteFrom('order_lines').where('id', '=', lineId).where('order_id', '=', orderId).executeTakeFirst();
    if (!del.numDeletedRows) throw new NotFoundError('Dòng đơn');
    await recompute(trx, orderId);
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'ORDER_LINE_REMOVE', entityType: 'order', entityId: orderId, ipAddress: meta.ipAddress,
    });
    return loadOrder(trx, orderId);
  });
}

export async function takePayment(orderId: string, input: TakePaymentInput, actor: Actor, meta: RequestMeta): Promise<OrderDto> {
  return db.transaction().execute(async (trx) => {
    const order = await lockOrder(trx, orderId);
    if (order.status === 'cancelled') throw new ConflictError('Đơn đã huỷ');
    const total = n(order.total_vnd);
    if (total <= 0) throw new ValidationError('Đơn chưa có dòng nào để thu');
    const paid = n((await trx.selectFrom('payments').select((eb) => eb.fn.sum<string>('amount_vnd').as('s')).where('order_id', '=', orderId).executeTakeFirst())?.s);
    const remaining = total - paid;
    if (input.amountVnd > remaining) throw new ValidationError(`Số tiền vượt quá còn lại (${remaining.toLocaleString('vi-VN')} ₫)`);

    // Trả trước: trừ thẳng số dư ví của khách (guard khóa/đủ số dư) trước khi ghi nhận thanh toán.
    if (input.method === 'prepaid') {
      await spendFromWallet(trx, order.patient_id, input.amountVnd, orderId, actor.id);
    }

    await trx.insertInto('payments').values({
      order_id: orderId, method: input.method, amount_vnd: input.amountVnd, received_by: actor.id,
    }).execute();

    const becamePaid = paid + input.amountVnd >= total;
    await recompute(trx, orderId);
    if (becamePaid) {
      await materializePackages(trx, orderId, order.patient_id);
      // Tích điểm theo tổng tiền ròng của đơn (đã trừ voucher/điểm) — idempotent theo đơn.
      await earnOnPaid(trx, orderId, order.patient_id, total, actor.id);
      // Hoa hồng cho nhân viên phụ trách (nếu có) — idempotent theo đơn.
      await commissionOnPaid(trx, { orderId, staffId: order.staff_id, patientId: order.patient_id }, total, actor.id);
      // Thưởng người giới thiệu khi đơn đầu tiên của khách thanh toán đủ — idempotent theo khách.
      await referralOnPaid(trx, orderId, order.patient_id, total, actor.id);
    }

    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'PAYMENT_TAKE', entityType: 'order', entityId: orderId,
      reason: `${input.amountVnd} ${input.method}`, ipAddress: meta.ipAddress,
    });
    await writePhiAccessLog(trx, {
      requestId: meta.requestId, patientId: order.patient_id, accessedBy: actor.id,
      accessType: 'modify', fieldsAccessed: ['payment'], ipAddress: meta.ipAddress,
    });
    return loadOrder(trx, orderId);
  });
}

async function sumPaid(trx: Transaction<Database>, orderId: string): Promise<number> {
  return n((await trx.selectFrom('payments').select((eb) => eb.fn.sum<string>('amount_vnd').as('s')).where('order_id', '=', orderId).executeTakeFirst())?.s);
}
const dateOnly = (v: Date | string) => new Date(v).toISOString().slice(0, 10);

/** Áp một voucher vào đơn (chỉ khi chưa thu tiền). Ghi 1 dòng order_adjustments. */
export async function applyVoucher(orderId: string, code: string, actor: Actor, meta: RequestMeta): Promise<OrderDto> {
  return db.transaction().execute(async (trx) => {
    const order = await lockOrder(trx, orderId);
    if (order.status === 'cancelled' || order.status === 'paid') throw new ConflictError('Đơn đã chốt/huỷ');
    if ((await sumPaid(trx, orderId)) > 0) throw new ConflictError('Đơn đã thu tiền — không áp voucher được');

    const v = await trx.selectFrom('vouchers').selectAll().where('code', '=', code.trim()).executeTakeFirst();
    if (!v || !v.active) throw new NotFoundError('Voucher');

    const today = dateOnly(new Date());
    if (v.valid_from && dateOnly(v.valid_from) > today) throw new ValidationError('Voucher chưa tới ngày áp dụng');
    if (v.valid_to && dateOnly(v.valid_to) < today) throw new ValidationError('Voucher đã hết hạn');
    if (v.usage_limit != null && v.used_count >= v.usage_limit) throw new ValidationError('Voucher đã hết lượt');

    const existing = await trx.selectFrom('order_adjustments').select('id').where('order_id', '=', orderId).where('kind', '=', 'voucher').executeTakeFirst();
    if (existing) throw new ConflictError('Đơn đã áp một voucher');

    if (v.per_patient_limit != null) {
      const used = await trx
        .selectFrom('order_adjustments as oa').innerJoin('orders as o', 'o.id', 'oa.order_id')
        .select((eb) => eb.fn.countAll<string>().as('c'))
        .where('oa.ref_id', '=', v.id).where('o.patient_id', '=', order.patient_id).executeTakeFirst();
      if (Number(used?.c ?? 0) >= v.per_patient_limit) throw new ValidationError('Bệnh nhân đã dùng hết lượt voucher này');
    }

    const subtotal = n((await trx.selectFrom('order_lines').select((eb) => eb.fn.sum<string>('amount_vnd').as('s')).where('order_id', '=', orderId).executeTakeFirst())?.s);
    if (subtotal < n(v.min_order_vnd)) throw new ValidationError(`Đơn tối thiểu ${n(v.min_order_vnd).toLocaleString('vi-VN')} ₫ mới áp được voucher`);
    const adjTotal = n((await trx.selectFrom('order_adjustments').select((eb) => eb.fn.sum<string>('amount_vnd').as('s')).where('order_id', '=', orderId).executeTakeFirst())?.s);

    let discount = v.discount_type === 'percent' ? Math.floor((subtotal * (v.percent ?? 0)) / 100) : n(v.amount_vnd);
    if (v.discount_type === 'percent' && v.max_discount_vnd != null) discount = Math.min(discount, n(v.max_discount_vnd));
    discount = Math.min(discount, subtotal - adjTotal);
    if (discount <= 0) throw new ValidationError('Voucher không giảm được cho đơn này');

    await trx.insertInto('order_adjustments').values({
      order_id: orderId, kind: 'voucher', ref_id: v.id, code: v.code, amount_vnd: discount, created_by: actor.id,
    }).execute();
    await trx.updateTable('vouchers').set((eb) => ({ used_count: eb('used_count', '+', 1) })).where('id', '=', v.id).execute();
    await recompute(trx, orderId);
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'VOUCHER_APPLY', entityType: 'order', entityId: orderId, reason: v.code, ipAddress: meta.ipAddress,
    });
    return loadOrder(trx, orderId);
  });
}

/** Gỡ một khoản giảm (voucher/điểm) khỏi đơn — chỉ khi chưa thu tiền. */
export async function removeAdjustment(orderId: string, adjId: string, actor: Actor, meta: RequestMeta): Promise<OrderDto> {
  return db.transaction().execute(async (trx) => {
    const order = await lockOrder(trx, orderId);
    if (order.status === 'cancelled' || order.status === 'paid') throw new ConflictError('Đơn đã chốt/huỷ');
    if ((await sumPaid(trx, orderId)) > 0) throw new ConflictError('Đơn đã thu tiền');
    const adj = await trx.selectFrom('order_adjustments').selectAll().where('id', '=', adjId).where('order_id', '=', orderId).executeTakeFirst();
    if (!adj) throw new NotFoundError('Khoản giảm');
    await trx.deleteFrom('order_adjustments').where('id', '=', adjId).execute();
    await reverseAdjustment(trx, order.patient_id, orderId, adj, actor.id);
    await recompute(trx, orderId);
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'ORDER_ADJUSTMENT_REMOVE', entityType: 'order', entityId: orderId, reason: adj.code ?? adj.kind, ipAddress: meta.ipAddress,
    });
    return loadOrder(trx, orderId);
  });
}

/** Đổi điểm tích lũy thành chiết khấu cấp đơn (chỉ khi chưa thu tiền, mỗi đơn 1 lần). */
export async function redeemToOrder(orderId: string, points: number, actor: Actor, meta: RequestMeta): Promise<OrderDto> {
  return db.transaction().execute(async (trx) => {
    const order = await lockOrder(trx, orderId);
    if (order.status === 'cancelled' || order.status === 'paid') throw new ConflictError('Đơn đã chốt/huỷ');
    if ((await sumPaid(trx, orderId)) > 0) throw new ConflictError('Đơn đã thu tiền — không đổi điểm được');
    if (!Number.isInteger(points) || points <= 0) throw new ValidationError('Số điểm phải là số nguyên dương');

    const existing = await trx.selectFrom('order_adjustments').select('id').where('order_id', '=', orderId).where('kind', '=', 'points').executeTakeFirst();
    if (existing) throw new ConflictError('Đơn đã đổi điểm — gỡ khoản cũ trước khi đổi lại');

    const bal = await loyaltyBalance(trx, order.patient_id);
    if (points > bal) throw new ValidationError(`Số dư điểm không đủ (còn ${bal} điểm)`);

    const { redeemVndPerPoint } = await loyaltyGetSettings(trx);
    const subtotal = n((await trx.selectFrom('order_lines').select((eb) => eb.fn.sum<string>('amount_vnd').as('s')).where('order_id', '=', orderId).executeTakeFirst())?.s);
    const adjTotal = n((await trx.selectFrom('order_adjustments').select((eb) => eb.fn.sum<string>('amount_vnd').as('s')).where('order_id', '=', orderId).executeTakeFirst())?.s);
    const room = subtotal - adjTotal;
    if (room <= 0) throw new ValidationError('Đơn đã giảm hết, không đổi thêm điểm được');

    // Không để chiết khấu vượt phần còn giảm được — cắt bớt số điểm dùng cho vừa.
    let used = points;
    let discount = used * redeemVndPerPoint;
    if (discount > room) {
      used = Math.floor(room / redeemVndPerPoint);
      discount = used * redeemVndPerPoint;
    }
    if (used <= 0 || discount <= 0) throw new ValidationError('Điểm không đổi được cho đơn này');

    await trx.insertInto('order_adjustments').values({
      order_id: orderId, kind: 'points', ref_id: null, code: `${used} điểm`, points: used, amount_vnd: discount, created_by: actor.id,
    }).execute();
    await trx.insertInto('loyalty_transactions').values({
      patient_id: order.patient_id, points: -used, kind: 'redeem', order_id: orderId, note: `Đổi điểm giảm đơn ${order.code}`, created_by: actor.id,
    }).execute();
    await recompute(trx, orderId);
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'POINTS_REDEEM', entityType: 'order', entityId: orderId, reason: `${used} điểm`, ipAddress: meta.ipAddress,
    });
    return loadOrder(trx, orderId);
  });
}

/** Đảo tác dụng phụ của một adjustment khi gỡ/huỷ: trả lượt voucher, hoàn điểm đã đổi. */
async function reverseAdjustment(
  trx: Transaction<Database>,
  patientId: string,
  orderId: string,
  adj: { kind: string; ref_id: string | null; points: number | null },
  createdBy: string,
): Promise<void> {
  if (adj.kind === 'voucher' && adj.ref_id) {
    await trx.updateTable('vouchers').set((eb) => ({ used_count: eb('used_count', '-', 1) }))
      .where('id', '=', adj.ref_id).where('used_count', '>', 0).execute();
  } else if (adj.kind === 'points' && adj.points) {
    await trx.insertInto('loyalty_transactions').values({
      patient_id: patientId, points: adj.points, kind: 'adjust', order_id: orderId, note: 'Hoàn điểm (gỡ/huỷ đơn)', created_by: createdBy,
    }).execute();
  }
}

export async function cancelOrder(orderId: string, actor: Actor, meta: RequestMeta): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const order = await lockOrder(trx, orderId);
    if ((await sumPaid(trx, orderId)) > 0) throw new ConflictError('Đơn đã thu tiền — cần hoàn tiền trước khi huỷ');
    // Đảo các khoản giảm (trả lượt voucher, hoàn điểm) trước khi chốt huỷ.
    const adjs = await trx.selectFrom('order_adjustments').select(['kind', 'ref_id', 'points']).where('order_id', '=', orderId).execute();
    for (const a of adjs) await reverseAdjustment(trx, order.patient_id, orderId, a, actor.id);
    await trx.updateTable('orders').set({ status: 'cancelled', updated_at: new Date() }).where('id', '=', orderId).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'ORDER_CANCEL', entityType: 'order', entityId: orderId, ipAddress: meta.ipAddress,
    });
  });
}

/** Gán / bỏ nhân viên phụ trách đơn (để tính hoa hồng khi thu đủ) — chỉ khi đơn chưa chốt. */
export async function setOrderStaff(orderId: string, staffId: string | null, actor: Actor, meta: RequestMeta): Promise<OrderDto> {
  return db.transaction().execute(async (trx) => {
    const order = await lockOrder(trx, orderId);
    if (order.status === 'paid' || order.status === 'cancelled') throw new ConflictError('Đơn đã chốt/huỷ');
    if (staffId) {
      const u = await trx.selectFrom('users').select('id').where('id', '=', staffId).where('status', '=', 'active').executeTakeFirst();
      if (!u) throw new NotFoundError('Nhân viên');
    }
    await trx.updateTable('orders').set({ staff_id: staffId, updated_at: new Date() }).where('id', '=', orderId).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'ORDER_SET_STAFF', entityType: 'order', entityId: orderId, reason: staffId ?? 'bỏ gán', ipAddress: meta.ipAddress,
    });
    return loadOrder(trx, orderId);
  });
}

export async function getOrder(orderId: string): Promise<OrderDto> {
  return loadOrder(db, orderId);
}

export async function listByPatient(patientId: string): Promise<OrderDto[]> {
  const rows = await db.selectFrom('orders').select(['id']).where('patient_id', '=', patientId).orderBy('created_at', 'desc').execute();
  return Promise.all(rows.map((r) => loadOrder(db, r.id)));
}

export type OrderSummaryDto = Omit<OrderDto, 'lines' | 'payments' | 'adjustments' | 'staffId' | 'staffName'>;

/** Sổ thanh toán (S18) — lọc theo trạng thái / mã đơn / MRN. */
export async function listOrders(q: ListOrdersQuery): Promise<OrderSummaryDto[]> {
  let query = db
    .selectFrom('orders as o')
    .innerJoin('patients as p', 'p.id', 'o.patient_id')
    .select(['o.id', 'o.code', 'o.patient_id', 'p.mrn', 'o.status', 'o.total_vnd', 'o.note', 'o.created_at']);
  if (q.status) query = query.where('o.status', '=', q.status);
  if (q.q) query = query.where((eb) => eb.or([eb('o.code', 'ilike', `%${q.q}%`), eb('p.mrn', 'ilike', `%${q.q}%`)]));
  const rows = await query.orderBy('o.created_at', 'desc').limit(200).execute();

  const paidMap = await paidByOrder(rows.map((r) => r.id));
  return rows.map((r) => {
    const total = n(r.total_vnd), paid = paidMap.get(r.id) ?? 0;
    return {
      id: r.id, code: r.code, patientId: r.patient_id, patientMrn: r.mrn, status: r.status,
      subtotalVnd: total, totalVnd: total, paidVnd: paid, remainingVnd: total - paid, note: r.note,
      createdAt: new Date(r.created_at).toISOString(),
    };
  });
}

/** Công nợ (S19) — đơn chưa thu đủ. */
export async function receivables(): Promise<{ total: number; count: number; items: OrderSummaryDto[] }> {
  const items = (await listOrders({ status: undefined })).filter((o) => o.status === 'unpaid' || o.status === 'partial');
  return { total: items.reduce((s, o) => s + o.remainingVnd, 0), count: items.length, items };
}

const ORDER_STATUS_VI: Record<string, string> = {
  draft: 'Nháp', unpaid: 'Chưa thu', partial: 'Thu một phần', paid: 'Đã thu đủ', cancelled: 'Đã huỷ',
};

/** Xuất sổ thanh toán ra CSV mở được bằng Excel (BOM UTF-8). Dùng lại bộ lọc của listOrders. */
export async function exportOrdersCsv(q: ListOrdersQuery): Promise<string> {
  const rows = await listOrders(q);
  return toCsv(
    ['Mã đơn', 'MRN', 'Trạng thái', 'Tổng (VND)', 'Đã thu (VND)', 'Còn lại (VND)', 'Ghi chú', 'Ngày tạo'],
    rows.map((o) => [
      o.code, o.patientMrn ?? '', ORDER_STATUS_VI[o.status] ?? o.status,
      o.totalVnd, o.paidVnd, o.remainingVnd, o.note ?? '', new Date(o.createdAt).toLocaleString('vi-VN'),
    ]),
  );
}

export interface PatientPackageDto {
  id: string; name: string; total: number; used: number; remaining: number;
  expiresAt: string | null; createdAt: string;
}

/** Thẻ buổi (gói) của bệnh nhân — phục vụ ô "buổi còn lại" và màn hình gắn gói vào lịch hẹn. */
export async function listPatientPackages(patientId: string): Promise<PatientPackageDto[]> {
  const rows = await db
    .selectFrom('customer_packages')
    .select(['id', 'name', 'total', 'used', 'expires_at', 'created_at'])
    .where('patient_id', '=', patientId)
    .orderBy('created_at', 'desc')
    .execute();
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    total: r.total,
    used: r.used,
    remaining: Math.max(0, r.total - r.used),
    expiresAt: r.expires_at ? new Date(r.expires_at).toISOString().slice(0, 10) : null,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

// ── nội bộ ──
async function lockOrder(trx: Transaction<Database>, orderId: string) {
  const o = await trx.selectFrom('orders').selectAll().where('id', '=', orderId).forUpdate().executeTakeFirst();
  if (!o) throw new NotFoundError('Đơn');
  return o;
}

async function recompute(trx: Transaction<Database>, orderId: string): Promise<void> {
  const cur = await trx.selectFrom('orders').select('status').where('id', '=', orderId).executeTakeFirstOrThrow();
  if (cur.status === 'cancelled') return;
  const subtotal = n((await trx.selectFrom('order_lines').select((eb) => eb.fn.sum<string>('amount_vnd').as('s')).where('order_id', '=', orderId).executeTakeFirst())?.s);
  const adj = n((await trx.selectFrom('order_adjustments').select((eb) => eb.fn.sum<string>('amount_vnd').as('s')).where('order_id', '=', orderId).executeTakeFirst())?.s);
  const total = Math.max(0, subtotal - adj);
  const paid = n((await trx.selectFrom('payments').select((eb) => eb.fn.sum<string>('amount_vnd').as('s')).where('order_id', '=', orderId).executeTakeFirst())?.s);
  const status = total === 0 ? 'draft' : paid >= total ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
  await trx.updateTable('orders').set({ total_vnd: total, status, updated_at: new Date() }).where('id', '=', orderId).execute();
}

async function materializePackages(trx: Transaction<Database>, orderId: string, patientId: string): Promise<void> {
  const lines = await trx.selectFrom('order_lines').select(['ref_id', 'name', 'qty']).where('order_id', '=', orderId).where('kind', '=', 'package').execute();
  for (const line of lines) {
    if (!line.ref_id) continue;
    const exists = await trx.selectFrom('customer_packages').select('id').where('order_id', '=', orderId).where('package_id', '=', line.ref_id).executeTakeFirst();
    if (exists) continue;
    const pkg = await trx.selectFrom('packages').select(['qty', 'validity_days']).where('id', '=', line.ref_id).executeTakeFirst();
    if (!pkg) continue;
    const expires = pkg.validity_days ? new Date(Date.now() + pkg.validity_days * 86_400_000) : null;
    await trx.insertInto('customer_packages').values({
      patient_id: patientId, package_id: line.ref_id, order_id: orderId,
      name: line.name, total: line.qty * pkg.qty, expires_at: expires,
    }).execute();
  }
}

async function paidByOrder(orderIds: string[]): Promise<Map<string, number>> {
  if (orderIds.length === 0) return new Map();
  const rows = await db.selectFrom('payments').select(['order_id', (eb) => eb.fn.sum<string>('amount_vnd').as('s')]).where('order_id', 'in', orderIds).groupBy('order_id').execute();
  return new Map(rows.map((r) => [r.order_id, n(r.s)]));
}

async function loadOrder(ex: Db, orderId: string): Promise<OrderDto> {
  const o = await ex.selectFrom('orders').selectAll().where('id', '=', orderId).executeTakeFirst();
  if (!o) throw new NotFoundError('Đơn');
  const [lines, payments, adjustments, staff] = await Promise.all([
    ex.selectFrom('order_lines').selectAll().where('order_id', '=', orderId).orderBy('created_at').execute(),
    ex.selectFrom('payments').selectAll().where('order_id', '=', orderId).orderBy('paid_at').execute(),
    ex.selectFrom('order_adjustments').selectAll().where('order_id', '=', orderId).orderBy('created_at').execute(),
    o.staff_id ? ex.selectFrom('users').select('full_name').where('id', '=', o.staff_id).executeTakeFirst() : Promise.resolve(undefined),
  ]);
  const total = n(o.total_vnd);
  const subtotal = lines.reduce((s, l) => s + n(l.amount_vnd), 0);
  const paid = payments.reduce((s, p) => s + n(p.amount_vnd), 0);
  return {
    id: o.id, code: o.code, patientId: o.patient_id, status: o.status,
    subtotalVnd: subtotal, totalVnd: total, paidVnd: paid, remainingVnd: total - paid, note: o.note,
    createdAt: new Date(o.created_at).toISOString(),
    staffId: o.staff_id, staffName: staff?.full_name ?? null,
    lines: lines.map((l) => ({ id: l.id, kind: l.kind, name: l.name, qty: l.qty, unitPriceVnd: n(l.unit_price_vnd), discountVnd: n(l.discount_vnd), amountVnd: n(l.amount_vnd) })),
    payments: payments.map((p) => ({ id: p.id, method: p.method, amountVnd: n(p.amount_vnd), paidAt: new Date(p.paid_at).toISOString() })),
    adjustments: adjustments.map((a) => ({ id: a.id, kind: a.kind, code: a.code, amountVnd: n(a.amount_vnd) })),
  };
}
