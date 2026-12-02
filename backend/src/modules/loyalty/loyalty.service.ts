import type { Transaction } from 'kysely';
import { db } from '../../db/index.js';
import type { Database } from '../../db/types.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError, ValidationError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';

type Db = typeof db | Transaction<Database>;
const n = (v: unknown) => Number(v ?? 0);

export interface LoyaltySettingsDto { earnPerVnd: number; redeemVndPerPoint: number }
export interface LoyaltyTxnDto { id: string; points: number; kind: string; orderId: string | null; note: string | null; createdAt: string }
export interface LoyaltyAccountDto { balance: number; settings: LoyaltySettingsDto; transactions: LoyaltyTxnDto[] }

/** Cấu hình tỉ lệ điểm (một dòng 'default'). */
export async function getSettings(ex: Db = db): Promise<LoyaltySettingsDto> {
  const s = await ex.selectFrom('loyalty_settings').selectAll().where('id', '=', 'default').executeTakeFirst();
  return { earnPerVnd: n(s?.earn_per_vnd) || 10_000, redeemVndPerPoint: n(s?.redeem_vnd_per_point) || 1_000 };
}

/** Số dư điểm của bệnh nhân = tổng points. */
export async function balance(ex: Db, patientId: string): Promise<number> {
  const r = await ex.selectFrom('loyalty_transactions').select((eb) => eb.fn.sum<string>('points').as('s')).where('patient_id', '=', patientId).executeTakeFirst();
  return n(r?.s);
}

export async function getAccount(patientId: string): Promise<LoyaltyAccountDto> {
  const p = await db.selectFrom('patients').select('id').where('id', '=', patientId).where('deleted_at', 'is', null).executeTakeFirst();
  if (!p) throw new NotFoundError('Bệnh nhân');
  const [bal, settings, txns] = await Promise.all([
    balance(db, patientId),
    getSettings(),
    db.selectFrom('loyalty_transactions').selectAll().where('patient_id', '=', patientId).orderBy('created_at', 'desc').limit(100).execute(),
  ]);
  return {
    balance: bal,
    settings,
    transactions: txns.map((t) => ({ id: t.id, points: t.points, kind: t.kind, orderId: t.order_id, note: t.note, createdAt: new Date(t.created_at).toISOString() })),
  };
}

/**
 * Cộng điểm khi đơn vừa thanh toán đủ — gọi trong takePayment (nhánh becamePaid).
 * Điểm = floor(tổng tiền ròng của đơn / earn_per_vnd). Idempotent theo order_id.
 */
export async function earnOnPaid(trx: Transaction<Database>, orderId: string, patientId: string, netVnd: number, createdBy: string): Promise<void> {
  const already = await trx.selectFrom('loyalty_transactions').select('id').where('order_id', '=', orderId).where('kind', '=', 'earn').executeTakeFirst();
  if (already) return;
  const { earnPerVnd } = await getSettings(trx);
  const points = Math.floor(netVnd / earnPerVnd);
  if (points <= 0) return;
  await trx.insertInto('loyalty_transactions').values({
    patient_id: patientId, points, kind: 'earn', order_id: orderId, note: 'Tích điểm khi thanh toán', created_by: createdBy,
  }).execute();
}

/** Cộng/trừ điểm thủ công (tặng/điều chỉnh). points khác 0; âm = trừ (không cho âm quá số dư). */
export async function adjustPoints(patientId: string, points: number, note: string | null, actor: Actor, meta: RequestMeta): Promise<LoyaltyAccountDto> {
  if (!Number.isInteger(points) || points === 0) throw new ValidationError('Số điểm phải là số nguyên khác 0');
  await db.transaction().execute(async (trx) => {
    const p = await trx.selectFrom('patients').select('id').where('id', '=', patientId).where('deleted_at', 'is', null).executeTakeFirst();
    if (!p) throw new NotFoundError('Bệnh nhân');
    if (points < 0) {
      const bal = await balance(trx, patientId);
      if (bal + points < 0) throw new ValidationError(`Không thể trừ quá số dư (còn ${bal} điểm)`);
    }
    await trx.insertInto('loyalty_transactions').values({
      patient_id: patientId, points, kind: 'adjust', order_id: null, note: note ?? null, created_by: actor.id,
    }).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'LOYALTY_ADJUST', entityType: 'patient', entityId: patientId, reason: `${points > 0 ? '+' : ''}${points}`, ipAddress: meta.ipAddress,
    });
  });
  return getAccount(patientId);
}
