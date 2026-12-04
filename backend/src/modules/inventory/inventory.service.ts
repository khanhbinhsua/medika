import type { Transaction } from 'kysely';
import { db } from '../../db/index.js';
import type { Database } from '../../db/types.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError, ValidationError, ConflictError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { toCsv } from '../report/report.service.js';
import type { CreateItemInput, UpdateItemInput, ReceiveInput, IssueInput, AdjustInput, ReportQuery } from './inventory.schemas.js';

type Db = typeof db | Transaction<Database>;
const n = (v: unknown) => Number(v ?? 0);

export interface ItemDto {
  id: string; code: string; name: string; unit: string; category: string | null;
  costVnd: number; reorderLevel: number; active: boolean; stock: number; lowStock: boolean; createdAt: string;
}
export interface MovementDto {
  id: string; kind: string; qty: number; unitCostVnd: number | null; reason: string | null; supplier: string | null; note: string | null; createdAt: string;
}
export interface ItemDetailDto extends ItemDto { movements: MovementDto[] }

async function balance(ex: Db, itemId: string): Promise<number> {
  const r = await ex.selectFrom('inventory_movements').select((eb) => eb.fn.sum<string>('qty').as('s')).where('item_id', '=', itemId).executeTakeFirst();
  return n(r?.s);
}

export async function listItems(includeInactive = false): Promise<ItemDto[]> {
  let q = db.selectFrom('inventory_items').selectAll().orderBy('name');
  if (!includeInactive) q = q.where('active', '=', true);
  const items = await q.execute();
  const stocks = await db.selectFrom('inventory_movements').select(['item_id', (eb) => eb.fn.sum<string>('qty').as('s')]).groupBy('item_id').execute();
  const stockMap = new Map(stocks.map((s) => [s.item_id, n(s.s)]));
  return items.map((i) => {
    const stock = stockMap.get(i.id) ?? 0;
    return {
      id: i.id, code: i.code, name: i.name, unit: i.unit, category: i.category,
      costVnd: n(i.cost_vnd), reorderLevel: i.reorder_level, active: i.active,
      stock, lowStock: stock <= i.reorder_level, createdAt: new Date(i.created_at).toISOString(),
    };
  });
}

export async function getItem(id: string): Promise<ItemDetailDto> {
  const i = await db.selectFrom('inventory_items').selectAll().where('id', '=', id).executeTakeFirst();
  if (!i) throw new NotFoundError('Vật tư');
  const [stock, movements] = await Promise.all([
    balance(db, id),
    db.selectFrom('inventory_movements').selectAll().where('item_id', '=', id).orderBy('created_at', 'desc').limit(100).execute(),
  ]);
  return {
    id: i.id, code: i.code, name: i.name, unit: i.unit, category: i.category,
    costVnd: n(i.cost_vnd), reorderLevel: i.reorder_level, active: i.active,
    stock, lowStock: stock <= i.reorder_level, createdAt: new Date(i.created_at).toISOString(),
    movements: movements.map((m) => ({
      id: m.id, kind: m.kind, qty: m.qty, unitCostVnd: m.unit_cost_vnd == null ? null : n(m.unit_cost_vnd),
      reason: m.reason, supplier: m.supplier, note: m.note, createdAt: new Date(m.created_at).toISOString(),
    })),
  };
}

export async function createItem(input: CreateItemInput, actor: Actor, meta: RequestMeta): Promise<ItemDetailDto> {
  const id = await db.transaction().execute(async (trx) => {
    const row = await trx.insertInto('inventory_items').values({
      ...(input.code ? { code: input.code } : {}),
      name: input.name, unit: input.unit, category: input.category ?? null,
      cost_vnd: input.costVnd ?? 0, reorder_level: input.reorderLevel ?? 0, created_by: actor.id,
    }).returning('id').executeTakeFirstOrThrow();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'INVENTORY_ITEM_CREATE', entityType: 'inventory_item', entityId: row.id, reason: input.name, ipAddress: meta.ipAddress,
    });
    return row.id;
  });
  return getItem(id);
}

export async function updateItem(id: string, input: UpdateItemInput, actor: Actor, meta: RequestMeta): Promise<ItemDetailDto> {
  await db.transaction().execute(async (trx) => {
    const row = await trx.updateTable('inventory_items').set({
      name: input.name, unit: input.unit, category: input.category ?? null,
      cost_vnd: input.costVnd, reorder_level: input.reorderLevel, active: input.active, updated_at: new Date(),
    }).where('id', '=', id).returning('id').executeTakeFirst();
    if (!row) throw new NotFoundError('Vật tư');
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'INVENTORY_ITEM_UPDATE', entityType: 'inventory_item', entityId: id, ipAddress: meta.ipAddress,
    });
  });
  return getItem(id);
}

async function requireActiveItem(trx: Transaction<Database>, id: string) {
  const i = await trx.selectFrom('inventory_items').select(['id', 'name', 'active']).where('id', '=', id).executeTakeFirst();
  if (!i) throw new NotFoundError('Vật tư');
  return i;
}

/** Nhập kho (+qty). Cập nhật giá nhập tham khảo nếu có. */
export async function receive(id: string, input: ReceiveInput, actor: Actor, meta: RequestMeta): Promise<ItemDetailDto> {
  if (input.qty <= 0) throw new ValidationError('Số lượng nhập phải lớn hơn 0');
  await db.transaction().execute(async (trx) => {
    const item = await requireActiveItem(trx, id);
    if (!item.active) throw new ConflictError('Vật tư đã ngừng dùng');
    await trx.insertInto('inventory_movements').values({
      item_id: id, kind: 'receipt', qty: input.qty, unit_cost_vnd: input.unitCostVnd ?? null,
      supplier: input.supplier ?? null, note: input.note ?? null, created_by: actor.id,
    }).execute();
    if (input.unitCostVnd != null) {
      await trx.updateTable('inventory_items').set({ cost_vnd: input.unitCostVnd, updated_at: new Date() }).where('id', '=', id).execute();
    }
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'INVENTORY_RECEIVE', entityType: 'inventory_item', entityId: id, reason: `+${input.qty}`, ipAddress: meta.ipAddress,
    });
  });
  return getItem(id);
}

/** Xuất kho (−qty) — chặn nếu tồn không đủ. */
export async function issue(id: string, input: IssueInput, actor: Actor, meta: RequestMeta): Promise<ItemDetailDto> {
  if (input.qty <= 0) throw new ValidationError('Số lượng xuất phải lớn hơn 0');
  await db.transaction().execute(async (trx) => {
    await requireActiveItem(trx, id);
    const stock = await balance(trx, id);
    if (input.qty > stock) throw new ValidationError(`Tồn không đủ (còn ${stock})`);
    await trx.insertInto('inventory_movements').values({
      item_id: id, kind: 'issue', qty: -input.qty, reason: input.reason ?? null, note: input.note ?? null, created_by: actor.id,
    }).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'INVENTORY_ISSUE', entityType: 'inventory_item', entityId: id, reason: `-${input.qty}${input.reason ? ` (${input.reason})` : ''}`, ipAddress: meta.ipAddress,
    });
  });
  return getItem(id);
}

/** Kiểm kê: nhập số tồn thực đếm được → ghi 1 dòng điều chỉnh bằng chênh lệch. */
export async function adjust(id: string, input: AdjustInput, actor: Actor, meta: RequestMeta): Promise<ItemDetailDto> {
  if (input.countedQty < 0) throw new ValidationError('Số tồn thực không hợp lệ');
  await db.transaction().execute(async (trx) => {
    await requireActiveItem(trx, id);
    const stock = await balance(trx, id);
    const delta = input.countedQty - stock;
    if (delta === 0) throw new ValidationError('Số tồn thực bằng tồn hiện tại — không cần điều chỉnh');
    await trx.insertInto('inventory_movements').values({
      item_id: id, kind: 'adjust', qty: delta, reason: 'Kiểm kê', note: input.note ?? null, created_by: actor.id,
    }).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'INVENTORY_ADJUST', entityType: 'inventory_item', entityId: id, reason: `${delta > 0 ? '+' : ''}${delta} → ${input.countedQty}`, ipAddress: meta.ipAddress,
    });
  });
  return getItem(id);
}

export interface NxtRowDto {
  itemId: string; code: string; name: string; unit: string;
  opening: number; inQty: number; outQty: number; closing: number;
}

/** Báo cáo Nhập–Xuất–Tồn trong khoảng [from, to]. Nhập = Σ qty>0; Xuất = Σ |qty<0| trong kỳ. */
export async function report(q: ReportQuery): Promise<NxtRowDto[]> {
  const from = new Date(`${q.from}T00:00:00`);
  const to = new Date(`${q.to}T23:59:59.999`);
  const items = await db.selectFrom('inventory_items').select(['id', 'code', 'name', 'unit']).orderBy('name').execute();
  const movements = await db.selectFrom('inventory_movements').select(['item_id', 'qty', 'created_at']).execute();

  const byItem = new Map<string, { opening: number; inQty: number; outQty: number }>();
  for (const i of items) byItem.set(i.id, { opening: 0, inQty: 0, outQty: 0 });
  for (const m of movements) {
    const agg = byItem.get(m.item_id);
    if (!agg) continue;
    const when = new Date(m.created_at);
    if (when < from) { agg.opening += m.qty; continue; }
    if (when > to) continue;
    if (m.qty > 0) agg.inQty += m.qty;
    else agg.outQty += -m.qty;
  }
  return items.map((i) => {
    const a = byItem.get(i.id)!;
    return { itemId: i.id, code: i.code, name: i.name, unit: i.unit, opening: a.opening, inQty: a.inQty, outQty: a.outQty, closing: a.opening + a.inQty - a.outQty };
  });
}

export async function reportCsv(q: ReportQuery): Promise<string> {
  const rows = await report(q);
  return toCsv(
    ['Mã', 'Tên vật tư', 'ĐVT', 'Tồn đầu', 'Nhập', 'Xuất', 'Tồn cuối'],
    rows.map((r) => [r.code, r.name, r.unit, r.opening, r.inQty, r.outQty, r.closing]),
  );
}
