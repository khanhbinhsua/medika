import { randomUUID } from 'node:crypto';
import type { Transaction } from 'kysely';
import { db } from '../../db/index.js';
import type { Database, PurchaseRequestStatus } from '../../db/types.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError, ValidationError, ConflictError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { toCsv } from '../report/report.service.js';
import type {
  CreateItemInput, UpdateItemInput, ReceiveInput, IssueInput, AdjustInput, ReportQuery,
  TransferInput, WarehouseInput, CreateRequestInput,
} from './inventory.schemas.js';

type Db = typeof db | Transaction<Database>;
const n = (v: unknown) => Number(v ?? 0);

async function defaultWarehouseId(ex: Db): Promise<string> {
  const w = await ex.selectFrom('warehouses').select('id').where('is_default', '=', true).executeTakeFirst();
  if (!w) throw new ConflictError('Chưa cấu hình kho mặc định');
  return w.id;
}

async function requireWarehouse(ex: Db, id: string): Promise<void> {
  const w = await ex.selectFrom('warehouses').select('id').where('id', '=', id).where('active', '=', true).executeTakeFirst();
  if (!w) throw new NotFoundError('Kho');
}

export interface ItemDto {
  id: string; code: string; name: string; unit: string; category: string | null;
  costVnd: number; reorderLevel: number; active: boolean; stock: number; lowStock: boolean; createdAt: string;
}
export interface MovementDto {
  id: string; kind: string; qty: number; unitCostVnd: number | null; reason: string | null; supplier: string | null; note: string | null; warehouseName: string | null; createdAt: string;
}
export interface WarehouseStockDto { warehouseId: string; code: string; name: string; stock: number }
export interface ItemDetailDto extends ItemDto { movements: MovementDto[]; stockByWarehouse: WarehouseStockDto[] }

async function balance(ex: Db, itemId: string, warehouseId?: string): Promise<number> {
  let q = ex.selectFrom('inventory_movements').select((eb) => eb.fn.sum<string>('qty').as('s')).where('item_id', '=', itemId);
  if (warehouseId) q = q.where('warehouse_id', '=', warehouseId);
  const r = await q.executeTakeFirst();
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
  const [stock, movements, perWh, warehouses] = await Promise.all([
    balance(db, id),
    db
      .selectFrom('inventory_movements')
      .leftJoin('warehouses', 'warehouses.id', 'inventory_movements.warehouse_id')
      .selectAll('inventory_movements')
      .select('warehouses.name as warehouse_name')
      .where('item_id', '=', id)
      .orderBy('inventory_movements.created_at', 'desc')
      .limit(100)
      .execute(),
    db
      .selectFrom('inventory_movements')
      .select(['warehouse_id', (eb) => eb.fn.sum<string>('qty').as('s')])
      .where('item_id', '=', id)
      .groupBy('warehouse_id')
      .execute(),
    db.selectFrom('warehouses').select(['id', 'code', 'name']).where('active', '=', true).orderBy('code').execute(),
  ]);
  const stockByWh = new Map(perWh.map((r) => [r.warehouse_id, n(r.s)]));
  return {
    id: i.id, code: i.code, name: i.name, unit: i.unit, category: i.category,
    costVnd: n(i.cost_vnd), reorderLevel: i.reorder_level, active: i.active,
    stock, lowStock: stock <= i.reorder_level, createdAt: new Date(i.created_at).toISOString(),
    stockByWarehouse: warehouses
      .map((w) => ({ warehouseId: w.id, code: w.code, name: w.name, stock: stockByWh.get(w.id) ?? 0 }))
      .filter((w) => w.stock !== 0),
    movements: movements.map((m) => ({
      id: m.id, kind: m.kind, qty: m.qty, unitCostVnd: m.unit_cost_vnd == null ? null : n(m.unit_cost_vnd),
      reason: m.reason, supplier: m.supplier, note: m.note, warehouseName: m.warehouse_name,
      createdAt: new Date(m.created_at).toISOString(),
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
    const warehouseId = input.warehouseId ?? (await defaultWarehouseId(trx));
    await requireWarehouse(trx, warehouseId);
    await trx.insertInto('inventory_movements').values({
      item_id: id, kind: 'receipt', qty: input.qty, unit_cost_vnd: input.unitCostVnd ?? null,
      supplier: input.supplier ?? null, note: input.note ?? null, warehouse_id: warehouseId, created_by: actor.id,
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
    const warehouseId = input.warehouseId ?? (await defaultWarehouseId(trx));
    await requireWarehouse(trx, warehouseId);
    const stock = await balance(trx, id, warehouseId);
    if (input.qty > stock) throw new ValidationError(`Tồn kho này không đủ (còn ${stock})`);
    await trx.insertInto('inventory_movements').values({
      item_id: id, kind: 'issue', qty: -input.qty, reason: input.reason ?? null, note: input.note ?? null, warehouse_id: warehouseId, created_by: actor.id,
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
    const warehouseId = input.warehouseId ?? (await defaultWarehouseId(trx));
    await requireWarehouse(trx, warehouseId);
    const stock = await balance(trx, id, warehouseId);
    const delta = input.countedQty - stock;
    if (delta === 0) throw new ValidationError('Số tồn thực bằng tồn hiện tại — không cần điều chỉnh');
    await trx.insertInto('inventory_movements').values({
      item_id: id, kind: 'adjust', qty: delta, reason: 'Kiểm kê', note: input.note ?? null, warehouse_id: warehouseId, created_by: actor.id,
    }).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'INVENTORY_ADJUST', entityType: 'inventory_item', entityId: id, reason: `${delta > 0 ? '+' : ''}${delta} → ${input.countedQty}`, ipAddress: meta.ipAddress,
    });
  });
  return getItem(id);
}

// ── Chuyển kho ──────────────────────────────────────────────────────────

export async function transfer(itemId: string, input: TransferInput, actor: Actor, meta: RequestMeta): Promise<ItemDetailDto> {
  if (input.fromWarehouseId === input.toWarehouseId) throw new ValidationError('Kho nguồn và kho đích phải khác nhau');
  await db.transaction().execute(async (trx) => {
    await requireActiveItem(trx, itemId);
    await requireWarehouse(trx, input.fromWarehouseId);
    await requireWarehouse(trx, input.toWarehouseId);
    const stock = await balance(trx, itemId, input.fromWarehouseId);
    if (input.qty > stock) throw new ValidationError(`Kho nguồn không đủ (còn ${stock})`);
    const transferId = randomUUID();
    await trx.insertInto('inventory_movements').values([
      { item_id: itemId, kind: 'transfer_out', qty: -input.qty, warehouse_id: input.fromWarehouseId, transfer_id: transferId, note: input.note ?? null, created_by: actor.id },
      { item_id: itemId, kind: 'transfer_in', qty: input.qty, warehouse_id: input.toWarehouseId, transfer_id: transferId, note: input.note ?? null, created_by: actor.id },
    ]).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'INVENTORY_TRANSFER', entityType: 'inventory_item', entityId: itemId, reason: `${input.qty} chuyển kho`, ipAddress: meta.ipAddress,
    });
  });
  return getItem(itemId);
}

// ── Kho ─────────────────────────────────────────────────────────────────

export interface WarehouseDto { id: string; code: string; name: string; branchId: string | null; isDefault: boolean; active: boolean }

export async function listWarehouses(includeInactive = false): Promise<WarehouseDto[]> {
  let q = db.selectFrom('warehouses').selectAll().orderBy('code');
  if (!includeInactive) q = q.where('active', '=', true);
  const rows = await q.execute();
  return rows.map((w) => ({ id: w.id, code: w.code, name: w.name, branchId: w.branch_id, isDefault: w.is_default, active: w.active }));
}

export async function createWarehouse(input: WarehouseInput, actor: Actor, meta: RequestMeta): Promise<WarehouseDto> {
  const row = await db.transaction().execute(async (trx) => {
    const w = await trx.insertInto('warehouses').values({ name: input.name, branch_id: input.branchId ?? null }).returningAll().executeTakeFirstOrThrow();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'WAREHOUSE_CREATE', entityType: 'warehouse', entityId: w.id, reason: input.name, ipAddress: meta.ipAddress,
    });
    return w;
  });
  return { id: row.id, code: row.code, name: row.name, branchId: row.branch_id, isDefault: row.is_default, active: row.active };
}

// ── Phiếu yêu cầu mua + duyệt ───────────────────────────────────────────

export interface RequestLineDto { id: string; itemId: string; itemName: string; itemUnit: string; qty: number; estUnitCostVnd: number | null }
export interface RequestDto {
  id: string; code: string; warehouseId: string; warehouseName: string; status: PurchaseRequestStatus;
  note: string | null; requestedByName: string; approvedByName: string | null; approvedAt: string | null;
  receivedAt: string | null; rejectReason: string | null; createdAt: string; lines: RequestLineDto[];
}

export async function listRequests(status?: PurchaseRequestStatus): Promise<RequestDto[]> {
  let q = db
    .selectFrom('purchase_requests')
    .innerJoin('warehouses', 'warehouses.id', 'purchase_requests.warehouse_id')
    .innerJoin('users as req', 'req.id', 'purchase_requests.requested_by')
    .leftJoin('users as apr', 'apr.id', 'purchase_requests.approved_by')
    .selectAll('purchase_requests')
    .select(['warehouses.name as warehouse_name', 'req.full_name as requested_by_name', 'apr.full_name as approved_by_name'])
    .orderBy('purchase_requests.created_at', 'desc');
  if (status) q = q.where('purchase_requests.status', '=', status);
  const reqs = await q.execute();
  if (reqs.length === 0) return [];

  const lines = await db
    .selectFrom('purchase_request_lines')
    .innerJoin('inventory_items', 'inventory_items.id', 'purchase_request_lines.item_id')
    .select([
      'purchase_request_lines.id', 'purchase_request_lines.request_id', 'purchase_request_lines.item_id',
      'purchase_request_lines.qty', 'purchase_request_lines.est_unit_cost_vnd',
      'inventory_items.name as item_name', 'inventory_items.unit as item_unit',
    ])
    .where('purchase_request_lines.request_id', 'in', reqs.map((r) => r.id))
    .execute();
  const linesBy = new Map<string, RequestLineDto[]>();
  for (const l of lines) {
    const arr = linesBy.get(l.request_id) ?? [];
    arr.push({ id: l.id, itemId: l.item_id, itemName: l.item_name, itemUnit: l.item_unit, qty: l.qty, estUnitCostVnd: l.est_unit_cost_vnd == null ? null : n(l.est_unit_cost_vnd) });
    linesBy.set(l.request_id, arr);
  }

  return reqs.map((r) => ({
    id: r.id, code: r.code, warehouseId: r.warehouse_id, warehouseName: r.warehouse_name, status: r.status,
    note: r.note, requestedByName: r.requested_by_name, approvedByName: r.approved_by_name,
    approvedAt: r.approved_at ? new Date(r.approved_at).toISOString() : null,
    receivedAt: r.received_at ? new Date(r.received_at).toISOString() : null,
    rejectReason: r.reject_reason, createdAt: new Date(r.created_at).toISOString(),
    lines: linesBy.get(r.id) ?? [],
  }));
}

async function getRequestDto(id: string): Promise<RequestDto> {
  const all = await listRequests();
  const found = all.find((r) => r.id === id);
  if (!found) throw new NotFoundError('Phiếu yêu cầu mua');
  return found;
}

export async function createRequest(input: CreateRequestInput, actor: Actor, meta: RequestMeta): Promise<RequestDto> {
  const id = await db.transaction().execute(async (trx) => {
    await requireWarehouse(trx, input.warehouseId);
    const r = await trx.insertInto('purchase_requests').values({
      warehouse_id: input.warehouseId, note: input.note ?? null, requested_by: actor.id,
    }).returning('id').executeTakeFirstOrThrow();
    await trx.insertInto('purchase_request_lines').values(
      input.lines.map((l) => ({ request_id: r.id, item_id: l.itemId, qty: l.qty, est_unit_cost_vnd: l.estUnitCostVnd ?? null })),
    ).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'PURCHASE_REQUEST_CREATE', entityType: 'purchase_request', entityId: r.id, ipAddress: meta.ipAddress,
    });
    return r.id;
  });
  return getRequestDto(id);
}

async function loadRequest(trx: Transaction<Database>, id: string) {
  const r = await trx.selectFrom('purchase_requests').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
  if (!r) throw new NotFoundError('Phiếu yêu cầu mua');
  return r;
}

export async function approveRequest(id: string, actor: Actor, meta: RequestMeta): Promise<RequestDto> {
  await db.transaction().execute(async (trx) => {
    const r = await loadRequest(trx, id);
    if (r.status !== 'pending') throw new ConflictError('Chỉ duyệt được phiếu đang chờ');
    await trx.updateTable('purchase_requests').set({ status: 'approved', approved_by: actor.id, approved_at: new Date(), updated_at: new Date() }).where('id', '=', id).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'PURCHASE_REQUEST_APPROVE', entityType: 'purchase_request', entityId: id, ipAddress: meta.ipAddress,
    });
  });
  return getRequestDto(id);
}

export async function rejectRequest(id: string, reason: string, actor: Actor, meta: RequestMeta): Promise<RequestDto> {
  await db.transaction().execute(async (trx) => {
    const r = await loadRequest(trx, id);
    if (r.status !== 'pending') throw new ConflictError('Chỉ từ chối được phiếu đang chờ');
    await trx.updateTable('purchase_requests').set({ status: 'rejected', approved_by: actor.id, approved_at: new Date(), reject_reason: reason, updated_at: new Date() }).where('id', '=', id).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'PURCHASE_REQUEST_REJECT', entityType: 'purchase_request', entityId: id, reason, ipAddress: meta.ipAddress,
    });
  });
  return getRequestDto(id);
}

export async function cancelRequest(id: string, actor: Actor, meta: RequestMeta): Promise<RequestDto> {
  await db.transaction().execute(async (trx) => {
    const r = await loadRequest(trx, id);
    if (r.status === 'received' || r.status === 'cancelled') throw new ConflictError('Phiếu đã kết thúc, không huỷ được');
    await trx.updateTable('purchase_requests').set({ status: 'cancelled', updated_at: new Date() }).where('id', '=', id).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'PURCHASE_REQUEST_CANCEL', entityType: 'purchase_request', entityId: id, ipAddress: meta.ipAddress,
    });
  });
  return getRequestDto(id);
}

/** Nhận hàng theo phiếu đã duyệt → sinh dòng nhập kho cho từng vật tư vào kho của phiếu. */
export async function receiveRequest(id: string, actor: Actor, meta: RequestMeta): Promise<RequestDto> {
  await db.transaction().execute(async (trx) => {
    const r = await loadRequest(trx, id);
    if (r.status !== 'approved') throw new ConflictError('Chỉ nhận hàng cho phiếu đã duyệt');
    const lines = await trx.selectFrom('purchase_request_lines').selectAll().where('request_id', '=', id).execute();
    for (const l of lines) {
      await trx.insertInto('inventory_movements').values({
        item_id: l.item_id, kind: 'receipt', qty: l.qty,
        unit_cost_vnd: l.est_unit_cost_vnd ?? null, note: `Nhận theo phiếu ${r.code}`,
        warehouse_id: r.warehouse_id, created_by: actor.id,
      }).execute();
      if (l.est_unit_cost_vnd != null) {
        await trx.updateTable('inventory_items').set({ cost_vnd: l.est_unit_cost_vnd, updated_at: new Date() }).where('id', '=', l.item_id).execute();
      }
    }
    await trx.updateTable('purchase_requests').set({ status: 'received', received_at: new Date(), updated_at: new Date() }).where('id', '=', id).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'PURCHASE_REQUEST_RECEIVE', entityType: 'purchase_request', entityId: id, reason: `${lines.length} vật tư`, ipAddress: meta.ipAddress,
    });
  });
  return getRequestDto(id);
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
