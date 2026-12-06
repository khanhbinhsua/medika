import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  listSuppliers,
  createSupplier,
  updateSupplier,
  listInvoices,
  createInvoice,
  payInvoice,
  fetchCashBook,
  createCashEntry,
  fetchClosedPeriods,
  closePeriod,
  reopenPeriod,
  formatVnd,
  INVOICE_STATUS_LABELS,
  CASH_CATEGORIES_IN,
  CASH_CATEGORIES_OUT,
} from '../lib/accounting';
import type { Supplier, SupplierInvoice, CashDirection } from '../lib/accounting';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Button, Alert, Badge, Skeleton, Input, Field, MoneyInput, cx } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { DialogShell } from '../components/DialogShell';

const selectCls = 'h-10 w-full rounded border border-rule-strong bg-surface px-3 text-sm text-ink';

function thisMonth(): string {
  return new Date().toISOString().slice(0, 7);
}
function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y ?? 0, m ?? 1, 0).getDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}
function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

type Tab = 'cash' | 'suppliers';

export function AccountingPage() {
  const can = useAuthStore((s) => s.can);
  const manage = can('accounting:manage');
  const [tab, setTab] = useState<Tab>('cash');

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader title="Kế toán · Công nợ" meta="Sổ quỹ tiền mặt · công nợ nhà cung cấp · chốt sổ" />

      <div className="flex gap-1.5">
        {([['cash', 'Sổ quỹ'], ['suppliers', 'Công nợ NCC']] as [Tab, string][]).map(([v, label]) => (
          <button
            key={v}
            type="button"
            onClick={() => setTab(v)}
            className={cx(
              'rounded-md border px-3 py-1 text-xs font-medium',
              tab === v ? 'border-accent text-accent' : 'border-rule-strong text-ink-soft hover:bg-surface-sunk',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'cash' ? <CashTab manage={manage} /> : <SuppliersTab manage={manage} />}
    </div>
  );
}

// ── Tab Sổ quỹ ─────────────────────────────────────────────────────────

function CashTab({ manage }: { manage: boolean }) {
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(thisMonth());
  const [adding, setAdding] = useState<CashDirection | null>(null);
  const range = monthRange(month);

  const book = useQuery({
    queryKey: ['cash-book', range],
    queryFn: () => fetchCashBook(range),
  });
  const periods = useQuery({ queryKey: ['closed-periods'], queryFn: fetchClosedPeriods });
  const closed = periods.data?.includes(month) ?? false;

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['cash-book'] });
    void queryClient.invalidateQueries({ queryKey: ['closed-periods'] });
  };

  const closeMut = useMutation({
    mutationFn: () => (closed ? reopenPeriod(month) : closePeriod(month)),
    onSuccess: () => {
      toast.success(closed ? `Đã mở lại kỳ ${month}` : `Đã chốt sổ kỳ ${month}`);
      invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value || thisMonth())}
          className="h-9 rounded-md border border-rule-strong bg-surface px-2 text-sm text-ink"
        />
        {closed && <Badge tone="warn">Đã chốt sổ</Badge>}
        <div className="ml-auto flex gap-2">
          {manage && (
            <>
              <Button variant="ghost" className="h-9 px-3 text-xs" disabled={closed} onClick={() => setAdding('in')}>
                + Ghi thu
              </Button>
              <Button variant="ghost" className="h-9 px-3 text-xs" disabled={closed} onClick={() => setAdding('out')}>
                − Ghi chi
              </Button>
              <Button
                variant={closed ? 'ghost' : 'primary'}
                className="h-9 px-3 text-xs"
                loading={closeMut.isPending}
                onClick={() => closeMut.mutate()}
              >
                {closed ? 'Mở lại kỳ' : 'Chốt sổ'}
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Số dư quỹ" value={book.data ? formatVnd(book.data.balanceAllTime) : '—'} tone="ink" />
        <Tile label="Thu trong kỳ" value={book.data ? formatVnd(book.data.totalIn) : '—'} tone="ok" />
        <Tile label="Chi trong kỳ" value={book.data ? formatVnd(book.data.totalOut) : '—'} tone="danger" />
        <Tile label="Chênh lệch kỳ" value={book.data ? formatVnd(book.data.net) : '—'} tone="ink" />
      </div>

      {book.isError && <Alert>{getErrorMessage(book.error)}</Alert>}

      {book.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : book.data && book.data.entries.length > 0 ? (
        <ul className="space-y-2">
          {book.data.entries.map((e) => (
            <li key={e.id} className="plate flex items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Badge tone={e.direction === 'in' ? 'ok' : 'danger'}>{e.direction === 'in' ? 'Thu' : 'Chi'}</Badge>
                  <span className="text-sm text-ink">{e.category}</span>
                  <span className="tabular text-xs text-ink-faint">{fmtDate(e.entryDate)}</span>
                </div>
                {e.note && <p className="mt-0.5 truncate text-xs text-ink-soft">{e.note}</p>}
                {e.createdByName && <p className="text-xs text-ink-faint">bởi {e.createdByName}</p>}
              </div>
              <span className={cx('tabular shrink-0 text-sm font-semibold', e.direction === 'in' ? 'text-ok' : 'text-danger')}>
                {e.direction === 'in' ? '+' : '−'}
                {formatVnd(e.amountVnd)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="plate border-dashed p-10 text-center text-sm text-ink-soft">
          Chưa có giao dịch quỹ trong kỳ này.
        </div>
      )}

      {adding && (
        <CashEntryDialog
          direction={adding}
          month={month}
          onClose={() => setAdding(null)}
          onSaved={() => {
            setAdding(null);
            invalidate();
          }}
        />
      )}
    </div>
  );
}

function Tile({ label, value, tone }: { label: string; value: string; tone: 'ink' | 'ok' | 'danger' }) {
  return (
    <div className="plate p-3">
      <div className="field-label">{label}</div>
      <div
        className={cx(
          'tabular mt-1 text-base font-semibold',
          tone === 'ok' ? 'text-ok' : tone === 'danger' ? 'text-danger' : 'text-ink',
        )}
      >
        {value}
      </div>
    </div>
  );
}

function CashEntryDialog({
  direction,
  month,
  onClose,
  onSaved,
}: {
  direction: CashDirection;
  month: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const cats = direction === 'in' ? CASH_CATEGORIES_IN : CASH_CATEGORIES_OUT;
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState(cats[0]);
  const [note, setNote] = useState('');
  // Mặc định: hôm nay nếu đang xem tháng hiện tại, ngược lại ngày đầu của tháng đang xem.
  const [entryDate, setEntryDate] = useState(
    month === thisMonth() ? new Date().toISOString().slice(0, 10) : `${month}-01`,
  );
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      createCashEntry({ direction, amountVnd: Number(amount), category, entryDate, ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: () => {
      toast.success(direction === 'in' ? 'Đã ghi thu' : 'Đã ghi chi');
      onSaved();
    },
    onError: (err) => setError(getErrorMessage(err)),
  });

  return (
    <DialogShell
      eyebrow="Sổ quỹ"
      title={direction === 'in' ? 'Ghi khoản thu' : 'Ghi khoản chi'}
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <form
        className="space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          mutation.mutate();
        }}
      >
        {error && <Alert>{error}</Alert>}
        <Field label="Số tiền (₫) *">
          <MoneyInput value={amount} onValueChange={setAmount} autoFocus />
        </Field>
        <Field label="Loại">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={selectCls}>
            {cats.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Ngày">
          <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
        </Field>
        <Field label="Ghi chú">
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" loading={mutation.isPending} disabled={!amount || Number(amount) <= 0}>
            Lưu
          </Button>
        </div>
      </form>
    </DialogShell>
  );
}

// ── Tab Công nợ NCC ────────────────────────────────────────────────────

function SuppliersTab({ manage }: { manage: boolean }) {
  const queryClient = useQueryClient();
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null | 'new'>(null);
  const [addingInvoice, setAddingInvoice] = useState(false);
  const [paying, setPaying] = useState<SupplierInvoice | null>(null);

  const suppliers = useQuery({ queryKey: ['suppliers'], queryFn: () => listSuppliers(true) });
  const invoices = useQuery({ queryKey: ['supplier-invoices'], queryFn: () => listInvoices() });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    void queryClient.invalidateQueries({ queryKey: ['supplier-invoices'] });
    void queryClient.invalidateQueries({ queryKey: ['cash-book'] });
  };

  return (
    <div className="space-y-5">
      {/* Nhà cung cấp */}
      <section className="plate">
        <div className="flex items-center justify-between border-b border-rule bg-surface-sunk px-4 py-2">
          <h2 className="field-label">Nhà cung cấp</h2>
          {manage && (
            <button onClick={() => setEditingSupplier('new')} className="text-xs text-accent hover:underline">
              + Thêm NCC
            </button>
          )}
        </div>
        <div className="p-4">
          {suppliers.isError && <Alert>{getErrorMessage(suppliers.error)}</Alert>}
          {suppliers.isPending ? (
            <Skeleton className="h-24 w-full" />
          ) : suppliers.data && suppliers.data.length > 0 ? (
            <ul className="space-y-2">
              {suppliers.data.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2 last:border-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-ink">{s.name}</span>
                      <span className="tabular text-xs text-ink-faint">{s.code}</span>
                      {!s.active && <Badge tone="neutral">Ngừng</Badge>}
                    </div>
                    {s.phone && <div className="text-xs text-ink-faint">{s.phone}</div>}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="tabular text-sm text-ink">
                      Nợ: <span className={s.outstandingVnd > 0 ? 'font-semibold text-danger' : 'text-ink-faint'}>{formatVnd(s.outstandingVnd)}</span>
                    </span>
                    {manage && (
                      <button onClick={() => setEditingSupplier(s)} className="text-xs text-accent hover:underline">
                        Sửa
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-soft">Chưa có nhà cung cấp.</p>
          )}
        </div>
      </section>

      {/* Khoản phải trả */}
      <section className="plate">
        <div className="flex items-center justify-between border-b border-rule bg-surface-sunk px-4 py-2">
          <h2 className="field-label">Khoản phải trả</h2>
          {manage && (suppliers.data?.length ?? 0) > 0 && (
            <button onClick={() => setAddingInvoice(true)} className="text-xs text-accent hover:underline">
              + Thêm khoản phải trả
            </button>
          )}
        </div>
        <div className="p-4">
          {invoices.isPending ? (
            <Skeleton className="h-24 w-full" />
          ) : invoices.data && invoices.data.length > 0 ? (
            <ul className="space-y-2">
              {invoices.data.map((inv) => (
                <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2 last:border-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="tabular text-xs text-ink-faint">{inv.code}</span>
                      <span className="text-sm text-ink">{inv.supplierName}</span>
                      <Badge tone={inv.status === 'paid' ? 'ok' : inv.status === 'cancelled' ? 'neutral' : 'warn'}>
                        {INVOICE_STATUS_LABELS[inv.status]}
                      </Badge>
                    </div>
                    <p className="truncate text-xs text-ink-soft">{inv.description}</p>
                    <div className="tabular text-xs text-ink-faint">
                      {formatVnd(inv.amountVnd)} · đã trả {formatVnd(inv.paidVnd)}
                      {inv.dueDate ? ` · hạn ${fmtDate(inv.dueDate)}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {inv.remainingVnd > 0 && inv.status !== 'cancelled' && (
                      <span className="tabular text-sm font-semibold text-danger">còn {formatVnd(inv.remainingVnd)}</span>
                    )}
                    {manage && (inv.status === 'open' || inv.status === 'partial') && (
                      <Button variant="ghost" className="h-7 px-2.5 text-xs" onClick={() => setPaying(inv)}>
                        Trả tiền
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-soft">Chưa có khoản phải trả.</p>
          )}
        </div>
      </section>

      {editingSupplier && (
        <SupplierDialog
          supplier={editingSupplier === 'new' ? null : editingSupplier}
          onClose={() => setEditingSupplier(null)}
          onSaved={() => {
            setEditingSupplier(null);
            invalidate();
          }}
        />
      )}
      {addingInvoice && suppliers.data && (
        <InvoiceDialog
          suppliers={suppliers.data.filter((s) => s.active)}
          onClose={() => setAddingInvoice(false)}
          onSaved={() => {
            setAddingInvoice(false);
            invalidate();
          }}
        />
      )}
      {paying && (
        <PayDialog
          invoice={paying}
          onClose={() => setPaying(null)}
          onSaved={() => {
            setPaying(null);
            invalidate();
          }}
        />
      )}
    </div>
  );
}

function SupplierDialog({ supplier, onClose, onSaved }: { supplier: Supplier | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(supplier?.name ?? '');
  const [phone, setPhone] = useState(supplier?.phone ?? '');
  const [note, setNote] = useState(supplier?.note ?? '');
  const [active, setActive] = useState(supplier?.active ?? true);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => {
      const input = { name: name.trim(), ...(phone.trim() ? { phone: phone.trim() } : {}), ...(note.trim() ? { note: note.trim() } : {}), active };
      return supplier ? updateSupplier(supplier.id, input) : createSupplier(input);
    },
    onSuccess: () => {
      toast.success('Đã lưu');
      onSaved();
    },
    onError: (err) => setError(getErrorMessage(err)),
  });

  return (
    <DialogShell eyebrow="Nhà cung cấp" title={supplier ? 'Sửa nhà cung cấp' : 'Thêm nhà cung cấp'} onClose={onClose} maxWidth="max-w-md">
      <form
        className="space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          mutation.mutate();
        }}
      >
        {error && <Alert>{error}</Alert>}
        <Field label="Tên NCC *">
          <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} autoFocus />
        </Field>
        <Field label="Điện thoại">
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} />
        </Field>
        <Field label="Ghi chú">
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        </Field>
        {supplier && (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-soft">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-3.5 w-3.5 accent-[rgb(var(--accent))]" />
            Đang hoạt động
          </label>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" loading={mutation.isPending} disabled={!name.trim()}>
            Lưu
          </Button>
        </div>
      </form>
    </DialogShell>
  );
}

function InvoiceDialog({ suppliers, onClose, onSaved }: { suppliers: Supplier[]; onClose: () => void; onSaved: () => void }) {
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? '');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      createInvoice({
        supplierId,
        description: description.trim(),
        amountVnd: Number(amount),
        invoiceDate,
        ...(dueDate ? { dueDate } : {}),
      }),
    onSuccess: () => {
      toast.success('Đã thêm khoản phải trả');
      onSaved();
    },
    onError: (err) => setError(getErrorMessage(err)),
  });

  return (
    <DialogShell eyebrow="Công nợ NCC" title="Thêm khoản phải trả" onClose={onClose} maxWidth="max-w-md">
      <form
        className="space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          mutation.mutate();
        }}
      >
        {error && <Alert>{error}</Alert>}
        <Field label="Nhà cung cấp *">
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={selectCls}>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Nội dung *">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} required maxLength={500} placeholder="Ví dụ: Nhập mỹ phẩm tháng 12" />
        </Field>
        <Field label="Số tiền (₫) *">
          <MoneyInput value={amount} onValueChange={setAmount} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ngày hoá đơn">
            <Input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
          </Field>
          <Field label="Hạn trả">
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" loading={mutation.isPending} disabled={!supplierId || !description.trim() || !amount}>
            Lưu
          </Button>
        </div>
      </form>
    </DialogShell>
  );
}

function PayDialog({ invoice, onClose, onSaved }: { invoice: SupplierInvoice; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState(String(invoice.remainingVnd));
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => payInvoice(invoice.id, { amountVnd: Number(amount), entryDate, ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: () => {
      toast.success('Đã ghi trả tiền NCC');
      onSaved();
    },
    onError: (err) => setError(getErrorMessage(err)),
  });

  return (
    <DialogShell eyebrow={invoice.code} title={`Trả tiền · ${invoice.supplierName}`} onClose={onClose} maxWidth="max-w-md">
      <form
        className="space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          mutation.mutate();
        }}
      >
        {error && <Alert>{error}</Alert>}
        <p className="text-sm text-ink-soft">
          Còn phải trả: <span className="tabular font-semibold text-danger">{formatVnd(invoice.remainingVnd)}</span>
        </p>
        <Field label="Số tiền trả (₫) *" hint="Ghi một dòng chi tiền mặt vào sổ quỹ.">
          <MoneyInput value={amount} onValueChange={setAmount} autoFocus />
        </Field>
        <Field label="Ngày">
          <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
        </Field>
        <Field label="Ghi chú">
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" loading={mutation.isPending} disabled={!amount || Number(amount) <= 0}>
            Xác nhận trả
          </Button>
        </div>
      </form>
    </DialogShell>
  );
}
