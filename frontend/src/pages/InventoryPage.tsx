import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  fetchItems, fetchItem, createItem, updateItem, receiveStock, issueStock, adjustStock,
  fetchNxtReport, exportNxtCsv, MOVEMENT_KIND_VI,
  type CreateItemBody,
} from '../lib/inventory';
import { vnd } from '../lib/billing';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Badge, Button, Field, Input, Skeleton, cx } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { DialogShell } from '../components/DialogShell';

const sel = 'h-10 w-full rounded-md border border-rule-strong bg-surface px-2 text-sm text-ink';
const digits = (v: string) => v.replace(/[^\d]/g, '');

export function InventoryPage() {
  const canManage = useAuthStore((s) => s.can)('inventory:manage');
  const [view, setView] = useState<'items' | 'report'>('items');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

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
        meta="Nhập / xuất / kiểm kê vật tư · cảnh báo tồn thấp · báo cáo Nhập–Xuất–Tồn"
        action={canManage && view === 'items' ? <Button onClick={() => setCreating(true)}>Thêm vật tư</Button> : undefined}
      />

      <div className="flex items-center gap-2">
        <Seg active={view === 'items'} onClick={() => setView('items')}>Vật tư{lowCount > 0 ? ` · ${lowCount} sắp hết` : ''}</Seg>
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
      ) : (
        <ReportView />
      )}

      {openId && <ItemDialog id={openId} canManage={canManage} onClose={() => setOpenId(null)} />}
      {creating && <CreateItemDialog onClose={() => setCreating(false)} />}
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

type Action = 'none' | 'receive' | 'issue' | 'adjust' | 'edit';

function ItemDialog({ id, canManage, onClose }: { id: string; canManage: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const item = useQuery({ queryKey: ['inventory-item', id], queryFn: () => fetchItem(id) });
  const [action, setAction] = useState<Action>('none');
  const [f, setF] = useState<Record<string, string>>({});
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['inventory-item', id] });
    void qc.invalidateQueries({ queryKey: ['inventory-items'] });
  };
  const done = (msg: string) => { setAction('none'); setF({}); refresh(); toast.success(msg); };

  const receive = useMutation({
    mutationFn: () => receiveStock(id, { qty: Number(f.qty), unitCostVnd: f.cost ? Number(f.cost) : undefined, supplier: f.supplier?.trim() || undefined, note: f.note?.trim() || undefined }),
    onSuccess: () => done('Đã nhập kho'), onError: (e) => toast.error(getErrorMessage(e)),
  });
  const issue = useMutation({
    mutationFn: () => issueStock(id, { qty: Number(f.qty), reason: f.reason?.trim() || undefined, note: f.note?.trim() || undefined }),
    onSuccess: () => done('Đã xuất kho'), onError: (e) => toast.error(getErrorMessage(e)),
  });
  const adjust = useMutation({
    mutationFn: () => adjustStock(id, { countedQty: Number(f.counted), note: f.note?.trim() || undefined }),
    onSuccess: () => done('Đã điều chỉnh tồn'), onError: (e) => toast.error(getErrorMessage(e)),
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
                  <Button variant="ghost" className="h-8 px-3 text-xs" onClick={() => { setF({ counted: String(i.stock) }); setAction('adjust'); }}>Kiểm kê</Button>
                  <Button variant="ghost" className="h-8 px-3 text-xs" onClick={openEdit}>Sửa</Button>
                </div>
              )}
            </div>

            {action === 'receive' && (
              <ActionForm onSubmit={() => Number(f.qty) > 0 && receive.mutate()} onCancel={() => setAction('none')} loading={receive.isPending} submit="Nhập kho" disabled={!f.qty || Number(f.qty) <= 0}>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Số lượng nhập *"><Input inputMode="numeric" value={f.qty ?? ''} onChange={(e) => set('qty', digits(e.target.value))} /></Field>
                  <Field label="Đơn giá nhập (₫)"><Input inputMode="numeric" value={f.cost ?? ''} onChange={(e) => set('cost', digits(e.target.value))} /></Field>
                </div>
                <Field label="Nhà cung cấp"><Input value={f.supplier ?? ''} onChange={(e) => set('supplier', e.target.value)} /></Field>
                <Field label="Ghi chú"><Input value={f.note ?? ''} onChange={(e) => set('note', e.target.value)} /></Field>
              </ActionForm>
            )}
            {action === 'issue' && (
              <ActionForm onSubmit={() => Number(f.qty) > 0 && issue.mutate()} onCancel={() => setAction('none')} loading={issue.isPending} submit="Xuất kho" disabled={!f.qty || Number(f.qty) <= 0}>
                <Field label="Số lượng xuất *"><Input inputMode="numeric" value={f.qty ?? ''} onChange={(e) => set('qty', digits(e.target.value))} /></Field>
                <Field label="Lý do (tiêu hao / hỏng / trả NCC…)"><Input value={f.reason ?? ''} onChange={(e) => set('reason', e.target.value)} /></Field>
                <Field label="Ghi chú"><Input value={f.note ?? ''} onChange={(e) => set('note', e.target.value)} /></Field>
              </ActionForm>
            )}
            {action === 'adjust' && (
              <ActionForm onSubmit={() => adjust.mutate()} onCancel={() => setAction('none')} loading={adjust.isPending} submit="Cập nhật tồn" disabled={f.counted === undefined || f.counted === ''}>
                <Field label="Số tồn thực đếm được *"><Input inputMode="numeric" value={f.counted ?? ''} onChange={(e) => set('counted', digits(e.target.value))} /></Field>
                <p className="text-xs text-ink-soft">Tồn hệ thống hiện tại: <span className="tabular">{i.stock}</span>. Ghi 1 dòng điều chỉnh bằng chênh lệch.</p>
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
          <Field label="Đơn giá nhập (₫)"><Input inputMode="numeric" value={f.cost ?? ''} onChange={(e) => set('cost', digits(e.target.value))} /></Field>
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
