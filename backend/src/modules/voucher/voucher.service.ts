import type { Selectable } from 'kysely';
import { db } from '../../db/index.js';
import type { VouchersTable } from '../../db/types.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import type { CreateVoucherInput, UpdateVoucherInput } from './voucher.schemas.js';

const n = (v: unknown) => (v == null ? null : Number(v));
const date = (v: unknown) => (v ? new Date(v as string).toISOString().slice(0, 10) : null);

export interface VoucherDto {
  id: string; code: string; campaign: string | null; discountType: string;
  percent: number | null; amountVnd: number | null; maxDiscountVnd: number | null; minOrderVnd: number;
  validFrom: string | null; validTo: string | null;
  usageLimit: number | null; usedCount: number; perPatientLimit: number | null;
  active: boolean; createdAt: string;
}

type Row = Selectable<VouchersTable>;

function toDto(r: Row): VoucherDto {
  return {
    id: r.id, code: r.code, campaign: r.campaign, discountType: r.discount_type,
    percent: r.percent, amountVnd: n(r.amount_vnd), maxDiscountVnd: n(r.max_discount_vnd), minOrderVnd: Number(r.min_order_vnd),
    validFrom: date(r.valid_from), validTo: date(r.valid_to),
    usageLimit: r.usage_limit, usedCount: r.used_count, perPatientLimit: r.per_patient_limit,
    active: r.active, createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function listVouchers(): Promise<VoucherDto[]> {
  const rows = await db.selectFrom('vouchers').selectAll().orderBy('created_at', 'desc').execute();
  return rows.map(toDto);
}

export async function createVoucher(input: CreateVoucherInput, actor: Actor, meta: RequestMeta): Promise<VoucherDto> {
  return db.transaction().execute(async (trx) => {
    const row = await trx
      .insertInto('vouchers')
      .values({
        ...(input.code ? { code: input.code } : {}),
        campaign: input.campaign ?? null,
        discount_type: input.discountType,
        percent: input.discountType === 'percent' ? (input.percent ?? null) : null,
        amount_vnd: input.discountType === 'fixed' ? (input.amountVnd ?? null) : null,
        max_discount_vnd: input.maxDiscountVnd ?? null,
        min_order_vnd: input.minOrderVnd,
        valid_from: input.validFrom ? new Date(input.validFrom) : null,
        valid_to: input.validTo ? new Date(input.validTo) : null,
        usage_limit: input.usageLimit ?? null,
        per_patient_limit: input.perPatientLimit ?? null,
        created_by: actor.id,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'VOUCHER_CREATE', entityType: 'voucher', entityId: row.id, reason: row.code, ipAddress: meta.ipAddress,
    });
    return toDto(row);
  });
}

export async function updateVoucher(id: string, input: UpdateVoucherInput, actor: Actor, meta: RequestMeta): Promise<VoucherDto> {
  return db.transaction().execute(async (trx) => {
    const row = await trx.updateTable('vouchers').set({ active: input.active }).where('id', '=', id).returningAll().executeTakeFirst();
    if (!row) throw new NotFoundError('Voucher');
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'VOUCHER_UPDATE', entityType: 'voucher', entityId: id, reason: input.active ? 'kích hoạt' : 'tắt', ipAddress: meta.ipAddress,
    });
    return toDto(row);
  });
}
