import type { Transaction } from 'kysely';
import { db } from '../../db/index.js';
import type { Database } from '../../db/types.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError, ValidationError, ConflictError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';

type Db = typeof db | Transaction<Database>;
const n = (v: unknown) => Number(v ?? 0);

export interface WalletTxnDto { id: string; amountVnd: number; kind: string; orderId: string | null; note: string | null; createdAt: string }
export interface WalletAccountDto { balance: number; locked: boolean; transactions: WalletTxnDto[] }

/** Số dư ví = tổng amount_vnd. */
export async function balance(ex: Db, patientId: string): Promise<number> {
  const r = await ex.selectFrom('wallet_transactions').select((eb) => eb.fn.sum<string>('amount_vnd').as('s')).where('patient_id', '=', patientId).executeTakeFirst();
  return n(r?.s);
}

async function requirePatient(ex: Db, patientId: string): Promise<{ mrn: string }> {
  const p = await ex.selectFrom('patients').select('mrn').where('id', '=', patientId).where('deleted_at', 'is', null).executeTakeFirst();
  if (!p) throw new NotFoundError('Bệnh nhân');
  return p;
}

/** Tạo bản ghi ví nếu chưa có; trả về trạng thái khóa. */
async function ensureWallet(trx: Transaction<Database>, patientId: string): Promise<{ locked: boolean }> {
  await trx.insertInto('patient_wallets').values({ patient_id: patientId }).onConflict((oc) => oc.column('patient_id').doNothing()).execute();
  const w = await trx.selectFrom('patient_wallets').select('locked').where('patient_id', '=', patientId).executeTakeFirstOrThrow();
  return { locked: w.locked };
}

async function touch(trx: Transaction<Database>, patientId: string): Promise<void> {
  await trx.updateTable('patient_wallets').set({ updated_at: new Date() }).where('patient_id', '=', patientId).execute();
}

export async function getAccount(patientId: string): Promise<WalletAccountDto> {
  await requirePatient(db, patientId);
  const [bal, w, txns] = await Promise.all([
    balance(db, patientId),
    db.selectFrom('patient_wallets').select('locked').where('patient_id', '=', patientId).executeTakeFirst(),
    db.selectFrom('wallet_transactions').selectAll().where('patient_id', '=', patientId).orderBy('created_at', 'desc').limit(100).execute(),
  ]);
  return {
    balance: bal,
    locked: w?.locked ?? false,
    transactions: txns.map((t) => ({ id: t.id, amountVnd: n(t.amount_vnd), kind: t.kind, orderId: t.order_id, note: t.note, createdAt: new Date(t.created_at).toISOString() })),
  };
}

/** Nạp tiền vào ví (+ tiền tặng tùy chọn). Nạp ví không tính điểm tích lũy. */
export async function topup(patientId: string, amountVnd: number, bonusVnd: number, note: string | null, actor: Actor, meta: RequestMeta): Promise<WalletAccountDto> {
  if (amountVnd <= 0) throw new ValidationError('Số tiền nạp phải lớn hơn 0');
  if (bonusVnd < 0) throw new ValidationError('Tiền tặng không hợp lệ');
  await db.transaction().execute(async (trx) => {
    await requirePatient(trx, patientId);
    const w = await ensureWallet(trx, patientId);
    if (w.locked) throw new ConflictError('Ví đang khóa — mở khóa trước khi nạp');
    await trx.insertInto('wallet_transactions').values({
      patient_id: patientId, amount_vnd: amountVnd, kind: 'topup', note: note ?? null, created_by: actor.id,
    }).execute();
    if (bonusVnd > 0) {
      await trx.insertInto('wallet_transactions').values({
        patient_id: patientId, amount_vnd: bonusVnd, kind: 'bonus', note: 'Tiền tặng khi nạp', created_by: actor.id,
      }).execute();
    }
    await touch(trx, patientId);
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'WALLET_TOPUP', entityType: 'patient', entityId: patientId, reason: `+${amountVnd}${bonusVnd > 0 ? ` (+${bonusVnd} tặng)` : ''}`, ipAddress: meta.ipAddress,
    });
  });
  return getAccount(patientId);
}

/** Chuyển số dư ví từ khách này sang khách khác. */
export async function transfer(fromId: string, toPatientId: string, amountVnd: number, actor: Actor, meta: RequestMeta): Promise<WalletAccountDto> {
  if (amountVnd <= 0) throw new ValidationError('Số tiền chuyển phải lớn hơn 0');
  if (fromId === toPatientId) throw new ValidationError('Không thể chuyển cho chính khách này');
  await db.transaction().execute(async (trx) => {
    const from = await requirePatient(trx, fromId);
    const to = await requirePatient(trx, toPatientId);
    const fw = await ensureWallet(trx, fromId);
    if (fw.locked) throw new ConflictError('Ví nguồn đang khóa');
    const tw = await ensureWallet(trx, toPatientId);
    if (tw.locked) throw new ConflictError('Ví nhận đang khóa');
    const bal = await balance(trx, fromId);
    if (amountVnd > bal) throw new ValidationError(`Số dư ví không đủ (còn ${bal.toLocaleString('vi-VN')} ₫)`);
    await trx.insertInto('wallet_transactions').values({
      patient_id: fromId, amount_vnd: -amountVnd, kind: 'transfer_out', note: `Chuyển cho ${to.mrn}`, created_by: actor.id,
    }).execute();
    await trx.insertInto('wallet_transactions').values({
      patient_id: toPatientId, amount_vnd: amountVnd, kind: 'transfer_in', note: `Nhận từ ${from.mrn}`, created_by: actor.id,
    }).execute();
    await touch(trx, fromId);
    await touch(trx, toPatientId);
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'WALLET_TRANSFER', entityType: 'patient', entityId: fromId, reason: `${amountVnd} → ${to.mrn}`, ipAddress: meta.ipAddress,
    });
  });
  return getAccount(fromId);
}

export async function setLock(patientId: string, locked: boolean, actor: Actor, meta: RequestMeta): Promise<WalletAccountDto> {
  await db.transaction().execute(async (trx) => {
    await requirePatient(trx, patientId);
    await ensureWallet(trx, patientId);
    await trx.updateTable('patient_wallets').set({ locked, updated_at: new Date() }).where('patient_id', '=', patientId).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'WALLET_LOCK', entityType: 'patient', entityId: patientId, reason: locked ? 'khóa' : 'mở khóa', ipAddress: meta.ipAddress,
    });
  });
  return getAccount(patientId);
}

/** Cộng thưởng vào ví (vd: thưởng giới thiệu) — gọi trong transaction, cộng kể cả khi ví khóa. */
export async function creditReferral(trx: Transaction<Database>, patientId: string, amountVnd: number, note: string, createdBy: string): Promise<void> {
  if (amountVnd <= 0) return;
  await ensureWallet(trx, patientId);
  await trx.insertInto('wallet_transactions').values({
    patient_id: patientId, amount_vnd: amountVnd, kind: 'bonus', note, created_by: createdBy,
  }).execute();
  await touch(trx, patientId);
}

/** Chi từ ví khi thu đơn bằng phương thức 'prepaid' — gọi trong takePayment (trong cùng transaction). */
export async function spendFromWallet(trx: Transaction<Database>, patientId: string, amountVnd: number, orderId: string, createdBy: string): Promise<void> {
  const w = await ensureWallet(trx, patientId);
  if (w.locked) throw new ConflictError('Ví đang khóa — không chi được');
  const bal = await balance(trx, patientId);
  if (amountVnd > bal) throw new ValidationError(`Số dư ví không đủ (còn ${bal.toLocaleString('vi-VN')} ₫)`);
  await trx.insertInto('wallet_transactions').values({
    patient_id: patientId, amount_vnd: -amountVnd, kind: 'spend', order_id: orderId, note: 'Thanh toán đơn bằng ví', created_by: createdBy,
  }).execute();
  await touch(trx, patientId);
}
