import type { Transaction } from 'kysely';
import { sql } from 'kysely';
import { db } from '../../db/index.js';
import type { Database, SupplierInvoiceStatus, CashDirection } from '../../db/types.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError, ConflictError, ValidationError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import type {
  SupplierInput,
  InvoiceInput,
  PayInput,
  CashEntryInput,
  CashQuery,
} from './accounting.schemas.js';

type Db = typeof db | Transaction<Database>;

function periodOf(dateStr: string): string {
  return dateStr.slice(0, 7);
}
function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Chặn ghi/sửa dòng tiền có ngày thuộc tháng đã chốt sổ. */
async function assertPeriodOpen(trx: Db, entryDate: string): Promise<void> {
  const period = periodOf(entryDate);
  const closed = await trx
    .selectFrom('accounting_periods')
    .select('period')
    .where('period', '=', period)
    .executeTakeFirst();
  if (closed) throw new ConflictError(`Kỳ ${period} đã chốt sổ — không thể ghi dòng tiền vào kỳ này`);
}

// ── Nhà cung cấp ──────────────────────────────────────────────────────

export interface SupplierDto {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  note: string | null;
  active: boolean;
  outstandingVnd: number;
}

export async function listSuppliers(includeInactive: boolean): Promise<SupplierDto[]> {
  let q = db.selectFrom('suppliers').selectAll().orderBy('name', 'asc');
  if (!includeInactive) q = q.where('active', '=', true);
  const rows = await q.execute();

  const debts = await db
    .selectFrom('supplier_invoices')
    .select((eb) => [
      'supplier_id',
      eb.fn.sum(sql<number>`amount_vnd - paid_vnd`).as('outstanding'),
    ])
    .where('status', 'in', ['open', 'partial'])
    .groupBy('supplier_id')
    .execute();
  const debtBy = new Map(debts.map((d) => [d.supplier_id, Number(d.outstanding)]));

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    phone: r.phone,
    note: r.note,
    active: r.active,
    outstandingVnd: debtBy.get(r.id) ?? 0,
  }));
}

export async function createSupplier(input: SupplierInput, actor: Actor, meta: RequestMeta): Promise<SupplierDto> {
  return db.transaction().execute(async (trx) => {
    const row = await trx
      .insertInto('suppliers')
      .values({
        name: input.name,
        phone: input.phone ?? null,
        note: input.note ?? null,
        created_by: actor.id,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    await writeAuditLog(trx, {
      requestId: meta.requestId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPPLIER_CREATE',
      entityType: 'supplier',
      entityId: row.id,
      ipAddress: meta.ipAddress,
    });

    return { ...toSupplier(row), outstandingVnd: 0 };
  });
}

export async function updateSupplier(
  id: string,
  input: SupplierInput,
  actor: Actor,
  meta: RequestMeta,
): Promise<SupplierDto> {
  return db.transaction().execute(async (trx) => {
    const row = await trx
      .updateTable('suppliers')
      .set({
        name: input.name,
        phone: input.phone ?? null,
        note: input.note ?? null,
        ...(input.active !== undefined ? { active: input.active } : {}),
      })
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst();
    if (!row) throw new NotFoundError('Nhà cung cấp');

    await writeAuditLog(trx, {
      requestId: meta.requestId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPPLIER_UPDATE',
      entityType: 'supplier',
      entityId: id,
      ipAddress: meta.ipAddress,
    });

    const out = await trx
      .selectFrom('supplier_invoices')
      .select((eb) => eb.fn.sum(sql<number>`amount_vnd - paid_vnd`).as('o'))
      .where('supplier_id', '=', id)
      .where('status', 'in', ['open', 'partial'])
      .executeTakeFirst();
    return { ...toSupplier(row), outstandingVnd: Number(out?.o ?? 0) };
  });
}

// ── Khoản phải trả NCC ────────────────────────────────────────────────

export interface InvoiceDto {
  id: string;
  code: string;
  supplierId: string;
  supplierName: string;
  description: string;
  amountVnd: number;
  paidVnd: number;
  remainingVnd: number;
  status: SupplierInvoiceStatus;
  invoiceDate: string;
  dueDate: string | null;
  createdAt: Date;
}

export async function listInvoices(supplierId?: string, status?: SupplierInvoiceStatus): Promise<InvoiceDto[]> {
  let q = db
    .selectFrom('supplier_invoices')
    .innerJoin('suppliers', 'suppliers.id', 'supplier_invoices.supplier_id')
    .selectAll('supplier_invoices')
    .select('suppliers.name as supplier_name')
    .orderBy('supplier_invoices.created_at', 'desc');
  if (supplierId) q = q.where('supplier_invoices.supplier_id', '=', supplierId);
  if (status) q = q.where('supplier_invoices.status', '=', status);
  const rows = await q.execute();
  return rows.map(toInvoice);
}

export async function createInvoice(input: InvoiceInput, actor: Actor, meta: RequestMeta): Promise<InvoiceDto> {
  return db.transaction().execute(async (trx) => {
    const supplier = await trx
      .selectFrom('suppliers')
      .select(['id', 'name'])
      .where('id', '=', input.supplierId)
      .executeTakeFirst();
    if (!supplier) throw new NotFoundError('Nhà cung cấp');

    const row = await trx
      .insertInto('supplier_invoices')
      .values({
        supplier_id: input.supplierId,
        description: input.description,
        amount_vnd: input.amountVnd,
        ...(input.invoiceDate ? { invoice_date: input.invoiceDate } : {}),
        due_date: input.dueDate ?? null,
        created_by: actor.id,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    await writeAuditLog(trx, {
      requestId: meta.requestId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPPLIER_INVOICE_CREATE',
      entityType: 'supplier_invoice',
      entityId: row.id,
      ipAddress: meta.ipAddress,
    });

    return toInvoice({ ...row, supplier_name: supplier.name });
  });
}

export async function payInvoice(
  invoiceId: string,
  input: PayInput,
  actor: Actor,
  meta: RequestMeta,
): Promise<InvoiceDto> {
  const entryDate = input.entryDate ?? todayStr();
  return db.transaction().execute(async (trx) => {
    const inv = await trx
      .selectFrom('supplier_invoices')
      .innerJoin('suppliers', 'suppliers.id', 'supplier_invoices.supplier_id')
      .select([
        'supplier_invoices.id',
        'supplier_invoices.supplier_id',
        'supplier_invoices.amount_vnd',
        'supplier_invoices.paid_vnd',
        'supplier_invoices.status',
        'suppliers.name as supplier_name',
      ])
      .where('supplier_invoices.id', '=', invoiceId)
      .forUpdate()
      .executeTakeFirst();
    if (!inv) throw new NotFoundError('Khoản phải trả');
    if (inv.status === 'cancelled') throw new ConflictError('Khoản phải trả đã huỷ');
    if (inv.status === 'paid') throw new ConflictError('Khoản phải trả đã thanh toán đủ');

    await assertPeriodOpen(trx, entryDate);

    const remaining = Number(inv.amount_vnd) - Number(inv.paid_vnd);
    if (input.amountVnd > remaining) {
      throw new ValidationError(`Số tiền trả vượt công nợ còn lại (${remaining.toLocaleString('vi-VN')}đ)`);
    }

    await trx
      .insertInto('cash_entries')
      .values({
        direction: 'out',
        amount_vnd: input.amountVnd,
        category: 'Trả nhà cung cấp',
        note: input.note ?? `Trả NCC ${inv.supplier_name}`,
        ref_type: 'supplier_invoice',
        ref_id: invoiceId,
        entry_date: entryDate,
        created_by: actor.id,
      })
      .execute();

    const newPaid = Number(inv.paid_vnd) + input.amountVnd;
    const newStatus: SupplierInvoiceStatus = newPaid >= Number(inv.amount_vnd) ? 'paid' : 'partial';
    await trx
      .updateTable('supplier_invoices')
      .set({ paid_vnd: newPaid, status: newStatus, updated_at: new Date() })
      .where('id', '=', invoiceId)
      .execute();

    await writeAuditLog(trx, {
      requestId: meta.requestId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPPLIER_INVOICE_PAY',
      entityType: 'supplier_invoice',
      entityId: invoiceId,
      changes: { paid: { old: Number(inv.paid_vnd), new: newPaid } },
      ipAddress: meta.ipAddress,
    });

    const row = await trx
      .selectFrom('supplier_invoices')
      .innerJoin('suppliers', 'suppliers.id', 'supplier_invoices.supplier_id')
      .selectAll('supplier_invoices')
      .select('suppliers.name as supplier_name')
      .where('supplier_invoices.id', '=', invoiceId)
      .executeTakeFirstOrThrow();
    return toInvoice(row);
  });
}

// ── Sổ quỹ tiền mặt ───────────────────────────────────────────────────

export interface CashEntryDto {
  id: string;
  direction: CashDirection;
  amountVnd: number;
  category: string;
  note: string | null;
  refType: string | null;
  refId: string | null;
  entryDate: string;
  createdByName: string;
  createdAt: Date;
}

export interface CashBook {
  entries: CashEntryDto[];
  totalIn: number;
  totalOut: number;
  net: number;
  balanceAllTime: number;
}

export async function listCashEntries(q: CashQuery): Promise<CashBook> {
  let base = db.selectFrom('cash_entries');
  if (q.from) base = base.where('entry_date', '>=', new Date(q.from));
  if (q.to) base = base.where('entry_date', '<=', new Date(q.to));

  const rows = await base
    .leftJoin('users', 'users.id', 'cash_entries.created_by')
    .selectAll('cash_entries')
    .select('users.full_name as created_by_name')
    .orderBy('cash_entries.entry_date', 'desc')
    .orderBy('cash_entries.created_at', 'desc')
    .execute();

  let totalIn = 0;
  let totalOut = 0;
  const entries = rows.map((r) => {
    const amount = Number(r.amount_vnd);
    if (r.direction === 'in') totalIn += amount;
    else totalOut += amount;
    return {
      id: r.id,
      direction: r.direction,
      amountVnd: amount,
      category: r.category,
      note: r.note,
      refType: r.ref_type,
      refId: r.ref_id,
      entryDate: typeof r.entry_date === 'string' ? r.entry_date : new Date(r.entry_date).toISOString().slice(0, 10),
      createdByName: r.created_by_name ?? '',
      createdAt: r.created_at,
    };
  });

  // Số dư quỹ toàn thời gian (không phụ thuộc bộ lọc ngày).
  const all = await db
    .selectFrom('cash_entries')
    .select((eb) => [
      eb.fn.sum(sql<number>`CASE WHEN direction = 'in' THEN amount_vnd ELSE 0 END`).as('i'),
      eb.fn.sum(sql<number>`CASE WHEN direction = 'out' THEN amount_vnd ELSE 0 END`).as('o'),
    ])
    .executeTakeFirst();
  const balanceAllTime = Number(all?.i ?? 0) - Number(all?.o ?? 0);

  return { entries, totalIn, totalOut, net: totalIn - totalOut, balanceAllTime };
}

export async function createCashEntry(
  input: CashEntryInput,
  actor: Actor,
  meta: RequestMeta,
): Promise<CashEntryDto> {
  const entryDate = input.entryDate ?? todayStr();
  return db.transaction().execute(async (trx) => {
    await assertPeriodOpen(trx, entryDate);

    const row = await trx
      .insertInto('cash_entries')
      .values({
        direction: input.direction,
        amount_vnd: input.amountVnd,
        category: input.category,
        note: input.note ?? null,
        entry_date: entryDate,
        created_by: actor.id,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    await writeAuditLog(trx, {
      requestId: meta.requestId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'CASH_ENTRY_CREATE',
      entityType: 'cash_entry',
      entityId: row.id,
      changes: { direction: { old: null, new: input.direction }, amount: { old: null, new: input.amountVnd } },
      ipAddress: meta.ipAddress,
    });

    return {
      id: row.id,
      direction: row.direction,
      amountVnd: Number(row.amount_vnd),
      category: row.category,
      note: row.note,
      refType: row.ref_type,
      refId: row.ref_id,
      entryDate,
      createdByName: '',
      createdAt: row.created_at,
    };
  });
}

// ── Chốt sổ theo tháng ────────────────────────────────────────────────

export async function listClosedPeriods(): Promise<string[]> {
  const rows = await db
    .selectFrom('accounting_periods')
    .select('period')
    .orderBy('period', 'desc')
    .execute();
  return rows.map((r) => r.period);
}

export async function closePeriod(period: string, actor: Actor, meta: RequestMeta): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const exists = await trx
      .selectFrom('accounting_periods')
      .select('period')
      .where('period', '=', period)
      .executeTakeFirst();
    if (exists) throw new ConflictError(`Kỳ ${period} đã chốt sổ`);

    await trx.insertInto('accounting_periods').values({ period, closed_by: actor.id }).execute();

    await writeAuditLog(trx, {
      requestId: meta.requestId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'ACCOUNTING_PERIOD_CLOSE',
      entityType: 'accounting_period',
      entityId: period,
      ipAddress: meta.ipAddress,
    });
  });
}

export async function reopenPeriod(period: string, actor: Actor, meta: RequestMeta): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const res = await trx.deleteFrom('accounting_periods').where('period', '=', period).executeTakeFirst();
    if (!res.numDeletedRows) throw new NotFoundError('Kỳ đã chốt');

    await writeAuditLog(trx, {
      requestId: meta.requestId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'ACCOUNTING_PERIOD_REOPEN',
      entityType: 'accounting_period',
      entityId: period,
      ipAddress: meta.ipAddress,
    });
  });
}

// ── nội bộ ────────────────────────────────────────────────────────────

interface SupplierRow {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  note: string | null;
  active: boolean;
}
function toSupplier(r: SupplierRow): Omit<SupplierDto, 'outstandingVnd'> {
  return { id: r.id, code: r.code, name: r.name, phone: r.phone, note: r.note, active: r.active };
}

interface InvoiceRow {
  id: string;
  code: string;
  supplier_id: string;
  supplier_name: string;
  description: string;
  amount_vnd: string | number;
  paid_vnd: string | number;
  status: SupplierInvoiceStatus;
  invoice_date: string | Date;
  due_date: string | Date | null;
  created_at: Date;
}
function toInvoice(r: InvoiceRow): InvoiceDto {
  const amount = Number(r.amount_vnd);
  const paid = Number(r.paid_vnd);
  const toDate = (v: string | Date) => (typeof v === 'string' ? v : new Date(v).toISOString().slice(0, 10));
  return {
    id: r.id,
    code: r.code,
    supplierId: r.supplier_id,
    supplierName: r.supplier_name,
    description: r.description,
    amountVnd: amount,
    paidVnd: paid,
    remainingVnd: amount - paid,
    status: r.status,
    invoiceDate: toDate(r.invoice_date),
    dueDate: r.due_date == null ? null : toDate(r.due_date),
    createdAt: r.created_at,
  };
}
