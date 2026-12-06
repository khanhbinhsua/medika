import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  fetchItems, fetchItem, createItem, updateItem, receiveStock, issueStock, adjustStock, transferStock,
  fetchNxtReport, exportNxtCsv, MOVEMENT_KIND_VI,
  fetchWarehouses, createWarehouse,
  fetchRequests, createRequest, approveRequest, rejectRequest, receiveRequest, cancelRequest, REQUEST_STATUS_VI,
  type CreateItemBody, type Warehouse, type PurchaseRequestStatus,
} from '../lib/inventory';
import { vnd } from '../lib/billing';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Badge, Button, Field, Input, MoneyInput, Skeleton, cx } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { DialogShell } from '../components/DialogShell';

const sel = 'h-10 w-full rounded-md border border-rule-strong bg-surface px-2 text-sm text-ink';
const digits = (v: string) => v.replace(/[^\d]/g, '');

export function InventoryPage() {
  const canManage = useAuthStore((s) => s.can)('inventory:manage');
  const [view, setView] = useState<'items' | 'requests' | 'report'>('items');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [managingWh, setManagingWh] = useState(false);

  const items = useQuery({ queryKey: ['inventory-items'], queryFn: () => fetchItems(false) });
  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    const list = items.data ?? [];
    if (!kw) return list;
    return list.filter((i) => i.name.toLowerCase().includes(kw) || i.code.toLowerCase().includes(kw) || (i.category ?? '').toLowerCase().includes(kw));
  }, [items.data, q]);
  const lowCount = (items.data ?? []).filter((i) => i.lowStock).length;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Kho vật tư"
        meta="Đa kho · nhập / xuất / chuyển kho · phiếu mua + duyệt · báo cáo NXT"
        action={
          canManage && view === 'items' ? (
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setManagingWh(true)}>Kho</Button>
              <Button onClick={() => setCreating(true)}>Thêm vật tư</Button>
            </div>
          ) : undefined
        }
      />

      <div className="flex items-center gap-2">
        <Seg active={view === 'items'} onClick={() => setView('items')}>Vật tư{lowCount > 0 ? ` · ${lowCount} sắp hết` : ''}</Seg>
        <Seg active={view === 'requests'} onClick={() => setView('requests')}>Phiếu mua</Seg>
        <Seg active={view === 'report'} onClick={() => setView('report')}>Báo cáo NXT</Seg>
      </div>

      {view === 'items' ? (
        <>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm theo tên / mã / nhóm…" className="max-w-sm" />
          {items.isError && <Alert>{getErrorMessage(items.error)}</Alert>}
          {items.isPending ? (
            <Skeleton className="h-48 w-full" />
          ) : filtered.length > 0 ? (
            <section className="plate overflow-hidden">
              <div className="divide-y divide-rule">
                {filtered.map((i) => (
                  <button key={i.id} type="button" onClick={() => setOpenId(i.id)} className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-left text-sm hover:bg-surface-sunk">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tabular text-xs font-medium text-accent">{i.code}</span>
                        <span className="font-medium">{i.name}</span>
                        {i.lowStock && <Badge tone="danger">Sắp hết</Badge>}
                        {!i.active && <Badge tone="neutral">Ngừng dùng</Badge>}
                      </div>
                      <div className="mt-0.5 text-xs text-ink-faint">
                        {i.category ? `${i.category} · ` : ''}ĐVT {i.unit}{i.reorderLevel > 0 ? ` · tối thiểu ${i.reorderLevel}` : ''}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className={cx('tabular text-lg font-semibold', i.lowStock ? 'text-danger' : 'text-ink')}>{i.stock}</div>
                      <div className="text-[11px] text-ink-faint">{i.unit}</div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ) : (
            <p className="py-10 text-center text-sm text-ink-soft">{q ? 'Không tìm thấy vật tư phù hợp.' : 'Chưa có vật tư nào.'}</p>
          )}
        </>
      ) : view === 'requests' ? (
        <PurchaseRequestsView canManage={canManage} />
      ) : (
        <ReportView />
      )}

      {openId && <ItemDialog id={openId} canManage={canManage} onClose={() => setOpenId(null)} />}
      {creating && <CreateItemDialog onClose={() => setCreating(false)} />}
      {managingWh && <WarehousesDialog canManage={canManage} onClose={() => setManagingWh(false)} />}
    </div>
  );
}

function Seg({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cx('rounded-md px-3 py-1.5 text-xs font-medium', active ? 'bg-accent text-white' : 'bg-surface-sunk text-ink-soft hover:text-ink')}>
      {children}
    </button>
  );
}

type Action = 'none' | 'receive' | 'issue' | 'adjust' | 'transfer' | 'edit';

function ItemDialog({ id, canManage, onClose }: { id: string; canManage: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const item = useQuery({ queryKey: ['inventory-item', id], queryFn: () => fetchItem(id) });
  const warehouses = useQuery({ queryKey: ['warehouses'], queryFn: () => fetchWarehouses(false) });
  const whs = warehouses.data ?? [];
  const defaultWhId = whs.find((w) => w.isDefault)?.id ?? whs[0]?.id ?? '';
  const [action, setAction] = useState<Action>('none');
  const [f, setF] = useState<Record<string, string>>({});
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const whId = () => f.warehouseId || defaultWhId;

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['inventory-item', id] });
    void qc.invalidateQueries({ queryKey: ['inventory-items'] });
  };
  const done = (msg: string) => { setAction('none'); setF({}); refresh(); toast.success(msg); };

  const receive = useMutation({
    mutationFn: () => receiveStock(id, { qty: Number(f.qty), unitCostVnd: f.cost ? Number(f.cost) : undefined, supplier: f.supplier?.trim() || undefined, note: f.note?.trim() || undefined, warehouseId: whId() || undefined }),
    onSuccess: () => done('Đã nhập kho'), onError: (e) => toast.error(getErrorMessage(e)),
  });
  const issue = useMutation({
    mutationFn: () => issueStock(id, { qty: Number(f.qty), reason: f.reason?.trim() || undefined, note: f.note?.trim() || undefined, warehouseId: whId() || undefined }),
    onSuccess: () => done('Đã xuất kho'), onError: (e) => toast.error(getErrorMessage(e)),
  });
  const adjust = useMutation({
    mutationFn: () => adjustStock(id, { countedQty: Number(f.counted), note: f.note?.trim() || undefined, warehouseId: whId() || undefined }),
    onSuccess: () => done('Đã điều chỉnh tồn'), onError: (e) => toast.error(getErrorMessage(e)),
  });
  const transfer = useMutation({
    mutationFn: () => transferStock(id, { fromWarehouseId: f.fromWh || defaultWhId || '', toWarehouseId: f.toWh || '', qty: Number(f.qty), note: f.note?.trim() || undefined }),
    onSuccess: () => done('Đã chuyển kho'), onError: (e) => toast.error(getErrorMessage(e)),
  });
  const save = useMutation({
    mutationFn: () => updateItem(id, {
      name: (f.name ?? '').trim(), unit: f.unit?.trim() || 'cái', category: f.category?.trim() || undefined,
      costVnd: Number(f.cost || 0), reorderLevel: Number(f.reorder || 0), active: f.active !== 'false',
    }),
    onSuccess: () => done('Đã lưu vật tư'), onError: (e) => toast.error(getErrorMessage(e)),
  });

  const i = item.data;
  const openEdit = () => { if (i) { setF({ name: i.name, unit: i.unit, category: i.category ?? '', cost: String(i.costVnd), reorder: String(i.reorderLevel), active: String(i.active) }); setAction('edit'); } };

  return (
    <DialogShell eyebrow={i ? i.code : 'Vật tư'} title={i ? i.name : 'Đang tải…'} onClose={onClose} maxWidth="max-w-xl">
      <div className="space-y-4 p-5">
        {item.isLoading ? <Skeleton className="h-40" /> : item.isError ? <Alert>{getErrorMessage(item.error)}</Alert> : i ? (
          <>
            <div className="flex items-center justify-between rounded-lg border border-rule bg-surface-sunk p-3">
              <div>
                <div className="field-label">Tồn hiện tại</div>
                <div className={cx('tabular text-2xl font-semibold', i.lowStock ? 'text-danger' : 'text-ink')}>{i.stock} <span className="text-sm font-normal text-ink-soft">{i.unit}</span></div>
                {i.lowStock && <Badge tone="danger">Dưới mức tối thiểu ({i.reorderLevel})</Badge>}
              </div>
              {canManage && (
                <div className="flex flex-wrap justify-end gap-2">
                  <Button className="h-8 px-3 text-xs" onClick={() => { setF({}); setAction('receive'); }}>Nhập</Button>
                  <Button variant="ghost" className="h-8 px-3 text-xs" onClick={() => { setF({}); setAction('issue'); }}>Xuất</Button>
                  <Button variant="ghost" className="h-8 px-3 text-xs" onClick={() => { setF({}); setAction('transfer'); }}>Chuyển kho</Button>
                  <Button variant="ghost" className="h-8 px-3 text-xs" onClick={() => { setF({}); setAction('adjust'); }}>Kiểm kê</Button>
                  <Button variant="ghost" className="h-8 px-3 text-xs" onClick={openEdit}>Sửa</Button>
                </div>
              )}
            </div>

            {i.stockByWarehouse.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {i.stockByWarehouse.map((w) => (
                  <span key={w.warehouseId} className="rounded border border-rule px-2 py-1 text-xs text-ink-soft">
                    {w.name}: <span className="tabular font-medium text-ink">{w.stock}</span>
                  </span>
                ))}
              </div>
            )}

            {action === 'receive' && (
              <ActionForm onSubmit={() => Number(f.qty) > 0 && receive.mutate()} onCancel={() => setAction('none')} loading={receive.isPending} submit="Nhập kho" disabled={!f.qty || Number(f.qty) <= 0}>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Số lượng nhập *"><Input inputMode="numeric" value={f.qty ?? ''} onChange={(e) => set('qty', digits(e.target.value))} /></Field>
                  <Field label="Đơn giá nhập (₫)"><MoneyInput value={f.cost ?? ''} onValueChange={(v) => set('cost', v)} /></Field>
                </div>
                {whs.length > 1 && <Field label="Kho nhập"><WhSelect whs={whs} value={whId()} onChange={(v) => set('warehouseId', v)} /></Field>}
                <Field label="Nhà cung cấp"><Input value={f.supplier ?? ''} onChange={(e) => set('supplier', e.target.value)} /></Field>
                <Field label="Ghi chú"><Input value={f.note ?? ''} onChange={(e) => set('note', e.target.value)} /></Field>
              </ActionForm>
            )}
            {action === 'issue' && (
              <ActionForm onSubmit={() => Number(f.qty) > 0 && issue.mutate()} onCancel={() => setAction('none')} loading={issue.isPending} submit="Xuất kho" disabled={!f.qty || Number(f.qty) <= 0}>
                <Field label="Số lượng xuất *"><Input inputMode="numeric" value={f.qty ?? ''} onChange={(e) => set('qty', digits(e.target.value))} /></Field>
                {whs.length > 1 && <Field label="Kho xuất"><WhSelect whs={whs} value={whId()} onChange={(v) => set('warehouseId', v)} /></Field>}
                <Field label="Lý do (tiêu hao / hỏng / trả NCC…)"><Input value={f.reason ?? ''} onChange={(e) => set('reason', e.target.value)} /></Field>
                <Field label="Ghi chú"><Input value={f.note ?? ''} onChange={(e) => set('note', e.target.value)} /></Field>
              </ActionForm>
            )}
            {action === 'adjust' && (
              <ActionForm onSubmit={() => adjust.mutate()} onCancel={() => setAction('none')} loading={adjust.isPending} submit="Cập nhật tồn" disabled={f.counted === undefined || f.counted === ''}>
                {whs.length > 1 && <Field label="Kho kiểm kê"><WhSelect whs={whs} value={whId()} onChange={(v) => set('warehouseId', v)} /></Field>}
                <Field label="Số tồn thực đếm được *"><Input inputMode="numeric" value={f.counted ?? ''} onChange={(e) => set('counted', digits(e.target.value))} /></Field>
                <p className="text-xs text-ink-soft">Nhập số tồn thực của kho đã chọn. Hệ thống ghi 1 dòng điều chỉnh bằng chênh lệch.</p>
                <Field label="Ghi chú"><Input value={f.note ?? ''} onChange={(e) => set('note', e.target.value)} /></Field>
              </ActionForm>
            )}

            {action === 'transfer' && (
              <ActionForm
                onSubmit={() => f.toWh && (f.fromWh || defaultWhId) !== f.toWh && Number(f.qty) > 0 && transfer.mutate()}
                onCancel={() => setAction('none')}
                loading={transfer.isPending}
                submit="Chuyển kho"
                disabled={!f.toWh || (f.fromWh || defaultWhId) === f.toWh || !f.qty || Number(f.qty) <= 0}
              >
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Từ kho *"><WhSelect whs={whs} value={f.fromWh || defaultWhId} onChange={(v) => set('fromWh', v)} /></Field>
                  <Field label="Đến kho *">
                    <select value={f.toWh ?? ''} onChange={(e) => set('toWh', e.target.value)} className={sel}>
                      <option value="">— chọn kho —</option>
                      {whs.map((w) => (
                        <option key={w.id} value={w.id}>{w.name}</option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field label="Số lượng *"><Input inputMode="numeric" value={f.qty ?? ''} onChange={(e) => set('qty', digits(e.target.value))} /></Field>
                <Field label="Ghi chú"><Input value={f.note ?? ''} onChange={(e) => set('note', e.target.value)} /></Field>
              </ActionForm>
            )}
            {action === 'edit' && (
              <ActionForm onSubmit={() => f.name?.trim() && save.mutate()} onCancel={() => setAction('none')} loading={save.isPending} submit="Lưu" disabled={!f.name?.trim()}>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Tên *"><Input value={f.name ?? ''} onChange={(e) => set('name', e.target.value)} /></Field>
                  <Field label="Đơn vị tính"><Input value={f.unit ?? ''} onChange={(e) => set('unit', e.target.value)} /></Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Nhóm"><Input value={f.category ?? ''} onChange={(e) => set('category', e.target.value)} /></Field>
                  <Field label="Tồn tối thiểu"><Input inputMode="numeric" value={f.reorder ?? ''} onChange={(e) => set('reorder', digits(e.target.value))} /></Field>
                </div>
                <Field label="Trạng thái">
                  <select value={f.active ?? 'true'} onChange={(e) => set('active', e.target.value)} className={sel}>
                    <option value="true">Đang dùng</option>
                    <option value="false">Ngừng dùng</option>
                  </select>
                </Field>
              </ActionForm>
            )}

            <div>
              <div className="field-label mb-1">Lịch sử kho</div>
              {i.movements.length === 0 ? (
                <p className="py-4 text-center text-sm text-ink-soft">Chưa có giao dịch.</p>
              ) : (
                <div className="divide-y divide-rule rounded-lg border border-rule">
                  {i.movements.map((m) => (
                    <div key={m.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                      <div className="min-w-0">
                        <span className="font-medium">{MOVEMENT_KIND_VI[m.kind] ?? m.kind}</span>
                        {m.warehouseName && <span className="ml-2 text-xs text-accent">{m.warehouseName}</span>}
                        {(m.reason || m.supplier || m.note) && <span className="ml-2 text-xs text-ink-soft">{[m.supplier, m.reason, m.note].filter(Boolean).join(' · ')}</span>}
                        <div className="text-[11px] text-ink-faint">{new Date(m.createdAt).toLocaleString('vi-VN')}{m.unitCostVnd != null ? ` · ${vnd(m.unitCostVnd)}/đv` : ''}</div>
                      </div>
                      <span className={cx('tabular font-medium', m.qty < 0 ? 'text-danger' : 'text-ok')}>{m.qty > 0 ? '+' : ''}{m.qty}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </DialogShell>
  );
}

function ActionForm({ children, onSubmit, onCancel, loading, submit, disabled }: { children: React.ReactNode; onSubmit: () => void; onCancel: () => void; loading: boolean; submit: string; disabled: boolean }) {
  return (
    <form className="space-y-3 rounded-lg border border-rule p-3" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      {children}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" className="h-8 px-3 text-xs" onClick={onCancel}>Huỷ</Button>
        <Button type="submit" className="h-8 px-3 text-xs" loading={loading} disabled={disabled}>{submit}</Button>
      </div>
    </form>
  );
}

function CreateItemDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Record<string, string>>({ unit: 'cái' });
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const create = useMutation({
    mutationFn: () => {
      const body: CreateItemBody = {
        name: (f.name ?? '').trim(), unit: f.unit?.trim() || 'cái', category: f.category?.trim() || undefined,
        costVnd: f.cost ? Number(f.cost) : undefined, reorderLevel: f.reorder ? Number(f.reorder) : undefined,
      };
      return createItem(body);
    },
    onSuccess: () => { toast.success('Đã thêm vật tư'); void qc.invalidateQueries({ queryKey: ['inventory-items'] }); onClose(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  return (
    <DialogShell eyebrow="Vật tư mới" title="Thêm vật tư" onClose={onClose} maxWidth="max-w-lg">
      <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); if (f.name?.trim()) create.mutate(); }}>
        <Field label="Tên vật tư *"><Input value={f.name ?? ''} onChange={(e) => set('name', e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Đơn vị tính"><Input value={f.unit ?? ''} onChange={(e) => set('unit', e.target.value)} placeholder="cái / hộp / ml…" /></Field>
          <Field label="Nhóm"><Input value={f.category ?? ''} onChange={(e) => set('category', e.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Đơn giá nhập (₫)"><MoneyInput value={f.cost ?? ''} onValueChange={(v) => set('cost', v)} /></Field>
          <Field label="Tồn tối thiểu (cảnh báo)"><Input inputMode="numeric" value={f.reorder ?? ''} onChange={(e) => set('reorder', digits(e.target.value))} /></Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button type="submit" loading={create.isPending} disabled={!f.name?.trim()}>Thêm</Button>
        </div>
      </form>
    </DialogShell>
  );
}

function WhSelect({ whs, value, onChange }: { whs: Warehouse[]; value: string; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={sel}>
      {whs.map((w) => (
        <option key={w.id} value={w.id}>{w.name}</option>
      ))}
    </select>
  );
}

function WarehousesDialog({ canManage, onClose }: { canManage: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const whs = useQuery({ queryKey: ['warehouses-all'], queryFn: () => fetchWarehouses(true) });
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: () => createWarehouse({ name: name.trim() }),
    onSuccess: () => {
      toast.success('Đã thêm kho');
      setName('');
      void qc.invalidateQueries({ queryKey: ['warehouses'] });
      void qc.invalidateQueries({ queryKey: ['warehouses-all'] });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  return (
    <DialogShell eyebrow="Kho" title="Danh sách kho" onClose={onClose} maxWidth="max-w-md">
      <div className="space-y-4 p-5">
        {whs.isPending ? (
          <Skeleton className="h-24" />
        ) : (
          <ul className="divide-y divide-rule rounded-lg border border-rule">
            {(whs.data ?? []).map((w) => (
              <li key={w.id} className="flex items-center justify-between px-3 py-2 text-sm">
                <span>
                  <span className="tabular text-xs text-accent">{w.code}</span> <span className="font-medium">{w.name}</span>
                  {w.isDefault && <Badge tone="accent">Mặc định</Badge>}
                  {!w.active && <Badge tone="neutral">Ngừng</Badge>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {canManage && (
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate(); }}>
            <Field label="Thêm kho mới"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Tên kho (vd: Kho chi nhánh Q1)" /></Field>
            <Button type="submit" className="h-10" loading={create.isPending} disabled={!name.trim()}>Thêm</Button>
          </form>
        )}
      </div>
    </DialogShell>
  );
}

function PurchaseRequestsView({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<PurchaseRequestStatus | ''>('');
  const [creating, setCreating] = useState(false);
  const reqs = useQuery({ queryKey: ['purchase-requests', status], queryFn: () => fetchRequests(status || undefined) });
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['purchase-requests'] });
    void qc.invalidateQueries({ queryKey: ['inventory-items'] });
  };
  const onErr = (e: unknown) => toast.error(getErrorMessage(e));
  const approve = useMutation({ mutationFn: (id: string) => approveRequest(id), onSuccess: () => { toast.success('Đã duyệt phiếu'); invalidate(); }, onError: onErr });
  const receive = useMutation({ mutationFn: (id: string) => receiveRequest(id), onSuccess: () => { toast.success('Đã nhận hàng, cập nhật tồn'); invalidate(); }, onError: onErr });
  const cancel = useMutation({ mutationFn: (id: string) => cancelRequest(id), onSuccess: () => { toast.success('Đã huỷ phiếu'); invalidate(); }, onError: onErr });
  const reject = useMutation({ mutationFn: (v: { id: string; reason: string }) => rejectRequest(v.id, v.reason), onSuccess: () => { toast.success('Đã từ chối phiếu'); invalidate(); }, onError: onErr });

  const STATUSES: (PurchaseRequestStatus | '')[] = ['', 'pending', 'approved', 'received', 'rejected', 'cancelled'];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5">
          {STATUSES.map((s) => (
            <button
              key={s || 'all'}
              type="button"
              onClick={() => setStatus(s)}
              className={cx('rounded-md border px-2.5 py-1 text-xs', status === s ? 'border-accent text-accent' : 'border-rule-strong text-ink-soft hover:bg-surface-sunk')}
            >
              {s === '' ? 'Tất cả' : REQUEST_STATUS_VI[s]}
            </button>
          ))}
        </div>
        {canManage && <Button className="ml-auto" onClick={() => setCreating(true)}>Tạo phiếu mua</Button>}
      </div>

      {reqs.isError && <Alert>{getErrorMessage(reqs.error)}</Alert>}
      {reqs.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : reqs.data && reqs.data.length > 0 ? (
        <ul className="space-y-2">
          {reqs.data.map((r) => (
            <li key={r.id} className="plate p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="tabular text-xs font-medium text-accent">{r.code}</span>
                  <Badge tone={r.status === 'received' ? 'ok' : r.status === 'rejected' || r.status === 'cancelled' ? 'neutral' : r.status === 'approved' ? 'accent' : 'warn'}>
                    {REQUEST_STATUS_VI[r.status]}
                  </Badge>
                  <span className="text-sm text-ink">{r.warehouseName}</span>
                </div>
                <span className="text-xs text-ink-faint">{r.requestedByName} · {new Date(r.createdAt).toLocaleDateString('vi-VN')}</span>
              </div>
              {r.note && <p className="mt-1 text-xs text-ink-soft">{r.note}</p>}
              <ul className="mt-2 divide-y divide-rule rounded border border-rule text-sm">
                {r.lines.map((l) => (
                  <li key={l.id} className="flex items-center justify-between px-3 py-1.5">
                    <span>{l.itemName} <span className="text-xs text-ink-faint">({l.itemUnit})</span></span>
                    <span className="tabular">{l.qty}{l.estUnitCostVnd != null ? ` × ${l.estUnitCostVnd.toLocaleString('vi-VN')}₫` : ''}</span>
                  </li>
                ))}
              </ul>
              {r.rejectReason && <p className="mt-1 text-xs text-danger">Từ chối: {r.rejectReason}</p>}
              {canManage && (r.status === 'pending' || r.status === 'approved') && (
                <div className="mt-2 flex flex-wrap justify-end gap-2">
                  {r.status === 'pending' && (
                    <>
                      <Button className="h-8 px-3 text-xs" loading={approve.isPending} onClick={() => approve.mutate(r.id)}>Duyệt</Button>
                      <Button variant="ghost" className="h-8 px-3 text-xs" onClick={() => {
                        const reason = window.prompt('Lý do từ chối phiếu?');
                        if (reason && reason.trim()) reject.mutate({ id: r.id, reason: reason.trim() });
                      }}>Từ chối</Button>
                    </>
                  )}
                  {r.status === 'approved' && (
                    <Button className="h-8 px-3 text-xs" loading={receive.isPending} onClick={() => receive.mutate(r.id)}>Nhận hàng</Button>
                  )}
                  <Button variant="danger" className="h-8 px-3 text-xs" onClick={() => cancel.mutate(r.id)}>Huỷ</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-10 text-center text-sm text-ink-soft">Chưa có phiếu yêu cầu mua nào.</p>
      )}

      {creating && <CreateRequestDialog onClose={() => setCreating(false)} onSaved={() => { setCreating(false); invalidate(); }} />}
    </section>
  );
}

function CreateRequestDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const items = useQuery({ queryKey: ['inventory-items'], queryFn: () => fetchItems(false) });
  const whs = useQuery({ queryKey: ['warehouses'], queryFn: () => fetchWarehouses(false) });
  const [warehouseId, setWarehouseId] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<{ itemId: string; qty: string; cost: string }[]>([{ itemId: '', qty: '', cost: '' }]);
  const [error, setError] = useState<string | null>(null);

  const defWh = whs.data?.find((w) => w.isDefault)?.id ?? whs.data?.[0]?.id ?? '';
  const whId = warehouseId || defWh;

  const setLine = (i: number, k: 'itemId' | 'qty' | 'cost', v: string) =>
    setLines((p) => p.map((l, idx) => (idx === i ? { ...l, [k]: v } : l)));
  const addLine = () => setLines((p) => [...p, { itemId: '', qty: '', cost: '' }]);
  const removeLine = (i: number) => setLines((p) => (p.length > 1 ? p.filter((_, idx) => idx !== i) : p));

  const valid = whId && lines.some((l) => l.itemId && Number(l.qty) > 0);
  const create = useMutation({
    mutationFn: () =>
      createRequest({
        warehouseId: whId,
        ...(note.trim() ? { note: note.trim() } : {}),
        lines: lines
          .filter((l) => l.itemId && Number(l.qty) > 0)
          .map((l) => ({ itemId: l.itemId, qty: Number(l.qty), ...(l.cost ? { estUnitCostVnd: Number(l.cost) } : {}) })),
      }),
    onSuccess: () => { toast.success('Đã tạo phiếu mua'); onSaved(); },
    onError: (e) => setError(getErrorMessage(e)),
  });

  return (
    <DialogShell eyebrow="Phiếu mua" title="Tạo phiếu yêu cầu mua" onClose={onClose} maxWidth="max-w-xl">
      <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); setError(null); if (valid) create.mutate(); }}>
        {error && <Alert>{error}</Alert>}
        <Field label="Kho nhận *">
          <select value={whId} onChange={(e) => setWarehouseId(e.target.value)} className={sel}>
            {(whs.data ?? []).map((w) => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
          </select>
        </Field>
        <div>
          <div className="field-label mb-1">Vật tư</div>
          <div className="space-y-2">
            {lines.map((l, i) => (
              <div key={i} className="flex items-center gap-2">
                <select value={l.itemId} onChange={(e) => setLine(i, 'itemId', e.target.value)} className={cx(sel, 'flex-1')}>
                  <option value="">— chọn vật tư —</option>
                  {(items.data ?? []).map((it) => (
                    <option key={it.id} value={it.id}>{it.name}</option>
                  ))}
                </select>
                <Input className="w-20" inputMode="numeric" placeholder="SL" value={l.qty} onChange={(e) => setLine(i, 'qty', digits(e.target.value))} />
                <Input className="w-28" inputMode="numeric" placeholder="Đơn giá dự kiến" value={l.cost} onChange={(e) => setLine(i, 'cost', digits(e.target.value))} />
                <button type="button" onClick={() => removeLine(i)} className="text-ink-faint hover:text-danger" aria-label="Xoá dòng">✕</button>
              </div>
            ))}
          </div>
          <button type="button" onClick={addLine} className="mt-2 text-xs text-accent hover:underline">+ Thêm dòng</button>
        </div>
        <Field label="Ghi chú"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button type="submit" loading={create.isPending} disabled={!valid}>Tạo phiếu</Button>
        </div>
      </form>
    </DialogShell>
  );
}

function ReportView() {
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 7)}-01`;
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [exporting, setExporting] = useState(false);
  const report = useQuery({ queryKey: ['inventory-report', from, to], queryFn: () => fetchNxtReport(from, to) });

  const onExport = async () => {
    setExporting(true);
    try { await exportNxtCsv(from, to); } catch (e) { toast.error(getErrorMessage(e)); } finally { setExporting(false); }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Từ ngày"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Đến ngày"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Button variant="ghost" className="h-10 px-3 text-xs" loading={exporting} onClick={onExport}>Tải CSV</Button>
      </div>
      {report.isError && <Alert>{getErrorMessage(report.error)}</Alert>}
      {report.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : report.data && report.data.length > 0 ? (
        <div className="plate overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-rule text-left text-xs text-ink-soft">
                <th className="px-3 py-2 font-medium">Mã</th>
                <th className="px-3 py-2 font-medium">Vật tư</th>
                <th className="px-3 py-2 text-right font-medium">Tồn đầu</th>
                <th className="px-3 py-2 text-right font-medium">Nhập</th>
                <th className="px-3 py-2 text-right font-medium">Xuất</th>
                <th className="px-3 py-2 text-right font-medium">Tồn cuối</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {report.data.map((r) => (
                <tr key={r.itemId}>
                  <td className="tabular px-3 py-2 text-xs text-accent">{r.code}</td>
                  <td className="px-3 py-2">{r.name} <span className="text-xs text-ink-faint">({r.unit})</span></td>
                  <td className="tabular px-3 py-2 text-right">{r.opening}</td>
                  <td className="tabular px-3 py-2 text-right text-ok">{r.inQty}</td>
                  <td className="tabular px-3 py-2 text-right text-danger">{r.outQty}</td>
                  <td className="tabular px-3 py-2 text-right font-medium">{r.closing}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="py-10 text-center text-sm text-ink-soft">Chưa có vật tư nào để báo cáo.</p>
      )}
    </section>
  );
}
