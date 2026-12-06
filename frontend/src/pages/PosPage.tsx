import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  fetchCatalog, createOrder, addLine, takePayment, vnd, METHODS, METHOD_VI,
  type CatalogService, type CatalogPackage,
} from '../lib/billing';
import { fetchPatients, fullName } from '../lib/patients';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Button, Input, MoneyInput, Skeleton, cx } from '../components/ui';
import { PageHeader } from '../components/PageHeader';

interface CartLine { key: string; kind: 'service' | 'package'; refId: string; name: string; unitPrice: number; qty: number }

export function PosPage() {
  const canManage = useAuthStore((s) => s.can)('billing:manage');
  const navigate = useNavigate();
  const catalog = useQuery({ queryKey: ['billing-catalog'], queryFn: fetchCatalog });

  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [patient, setPatient] = useState<{ id: string; label: string } | null>(null);
  const [method, setMethod] = useState<string>('cash');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const s of catalog.data?.services ?? []) if (s.category) set.add(s.category);
    return [...set].sort();
  }, [catalog.data]);

  const services = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (catalog.data?.services ?? []).filter((s) =>
      (!cat || s.category === cat) && (!term || s.name.toLowerCase().includes(term)),
    );
  }, [catalog.data, q, cat]);
  const packages = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (catalog.data?.packages ?? []).filter((p) => !cat && (!term || p.name.toLowerCase().includes(term)));
  }, [catalog.data, q, cat]);

  const total = cart.reduce((s, l) => s + l.unitPrice * l.qty, 0);

  function addToCart(kind: 'service' | 'package', ref: CatalogService | CatalogPackage) {
    const key = `${kind}:${ref.id}`;
    setCart((prev) => {
      const found = prev.find((l) => l.key === key);
      if (found) return prev.map((l) => (l.key === key ? { ...l, qty: l.qty + 1 } : l));
      return [...prev, { key, kind, refId: ref.id, name: ref.name, unitPrice: ref.priceVnd, qty: 1 }];
    });
  }
  function setQty(key: string, delta: number) {
    setCart((prev) => prev.flatMap((l) => {
      if (l.key !== key) return [l];
      const qty = l.qty + delta;
      return qty <= 0 ? [] : [{ ...l, qty }];
    }));
  }
  function reset() { setCart([]); setPatient(null); setAmount(''); setMethod('cash'); }

  async function checkout(withPayment: boolean) {
    if (!patient || cart.length === 0) return;
    setBusy(true);
    try {
      const order = await createOrder(patient.id);
      for (const l of cart) {
        await addLine(order.id, l.kind === 'service' ? { serviceId: l.refId, qty: l.qty } : { packageId: l.refId, qty: l.qty });
      }
      if (withPayment) {
        const pay = amount ? Number(amount) : total;
        if (pay > 0) await takePayment(order.id, method, pay);
        toast.success(`Đã thu ${vnd(Math.min(pay, total))} · đơn ${order.code}`);
      } else {
        toast.success(`Đã lưu đơn ${order.code} (chưa thu)`);
      }
      reset();
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!canManage) return <Alert>Bạn không có quyền bán hàng (billing:manage).</Alert>;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader title="Bán nhanh (POS)" meta="Bấm chọn dịch vụ/gói → thu tiền ngay — tối ưu máy tính bảng ở quầy" />

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        {/* Lưới dịch vụ/sản phẩm */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm dịch vụ / gói…" className="h-9 max-w-[16rem]" />
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setCat('')} className={cx('rounded-md border px-2.5 py-1 text-xs', !cat ? 'border-accent text-accent' : 'border-rule-strong text-ink-soft hover:bg-surface-sunk')}>Tất cả</button>
              {categories.map((c) => (
                <button key={c} type="button" onClick={() => setCat(c)} className={cx('rounded-md border px-2.5 py-1 text-xs', cat === c ? 'border-accent text-accent' : 'border-rule-strong text-ink-soft hover:bg-surface-sunk')}>{c}</button>
              ))}
            </div>
          </div>

          {catalog.isError ? (
            <Alert>{getErrorMessage(catalog.error)}</Alert>
          ) : catalog.isPending ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {services.map((s) => (
                <button key={s.id} type="button" onClick={() => addToCart('service', s)}
                  className="flex min-h-[72px] flex-col justify-between rounded-lg border border-rule-strong bg-surface p-3 text-left transition-colors hover:border-accent hover:bg-surface-sunk active:scale-[0.98]">
                  <span className="line-clamp-2 text-sm font-medium text-ink">{s.name}</span>
                  <span className="tabular mt-1 text-xs text-accent">{vnd(s.priceVnd)}</span>
                </button>
              ))}
              {packages.map((p) => (
                <button key={p.id} type="button" onClick={() => addToCart('package', p)}
                  className="flex min-h-[72px] flex-col justify-between rounded-lg border border-dashed border-rule-strong bg-surface p-3 text-left transition-colors hover:border-accent hover:bg-surface-sunk active:scale-[0.98]">
                  <span className="line-clamp-2 text-sm font-medium text-ink">{p.name} <span className="text-ink-faint">({p.qty} {p.unit})</span></span>
                  <span className="tabular mt-1 text-xs text-accent">{vnd(p.priceVnd)}</span>
                </button>
              ))}
              {services.length === 0 && packages.length === 0 && (
                <p className="col-span-full py-8 text-center text-sm text-ink-soft">Không có mục phù hợp.</p>
              )}
            </div>
          )}
        </div>

        {/* Giỏ hàng + thanh toán */}
        <div className="plate flex max-h-[calc(100vh-10rem)] flex-col lg:sticky lg:top-4">
          <div className="border-b border-rule p-3">
            <PatientPicker value={patient} onPick={setPatient} />
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            {cart.length === 0 ? (
              <p className="py-10 text-center text-sm text-ink-soft">Giỏ trống — bấm dịch vụ bên trái để thêm.</p>
            ) : (
              <ul className="space-y-2">
                {cart.map((l) => (
                  <li key={l.key} className="flex items-center gap-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{l.name}</div>
                      <div className="tabular text-xs text-ink-faint">{vnd(l.unitPrice)} × {l.qty} = {vnd(l.unitPrice * l.qty)}</div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => setQty(l.key, -1)} className="h-7 w-7 rounded border border-rule-strong text-ink-soft hover:bg-surface-sunk">−</button>
                      <span className="tabular w-6 text-center">{l.qty}</span>
                      <button type="button" onClick={() => setQty(l.key, 1)} className="h-7 w-7 rounded border border-rule-strong text-ink-soft hover:bg-surface-sunk">+</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-3 border-t border-rule p-3">
            <div className="flex items-center justify-between">
              <span className="field-label">Tổng cộng</span>
              <span className="tabular text-xl font-semibold">{vnd(total)}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {METHODS.filter((m) => m !== 'prepaid').map((m) => (
                <button key={m} type="button" onClick={() => setMethod(m)}
                  className={cx('rounded-md border px-2.5 py-1 text-xs', method === m ? 'border-accent text-accent' : 'border-rule-strong text-ink-soft hover:bg-surface-sunk')}>
                  {METHOD_VI[m]}
                </button>
              ))}
            </div>
            <MoneyInput value={amount} onValueChange={setAmount} placeholder={`Số tiền thu (mặc định ${vnd(total)})`} />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={!patient || cart.length === 0 || busy} onClick={() => checkout(false)}>Lưu, thu sau</Button>
              <Button loading={busy} disabled={!patient || cart.length === 0} onClick={() => checkout(true)}>Thu tiền</Button>
            </div>
            <button type="button" className="w-full text-center text-xs text-ink-faint hover:text-ink-soft" onClick={() => navigate('/thu-ngan')}>
              Cần voucher/đổi điểm/công nợ? Mở màn Thu ngân →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PatientPicker({ value, onPick }: { value: { id: string; label: string } | null; onPick: (v: { id: string; label: string } | null) => void }) {
  const [term, setTerm] = useState('');
  const search = useQuery({
    queryKey: ['pos-patient-search', term],
    queryFn: () => fetchPatients({ page: 1, pageSize: 6, q: term.trim() }),
    enabled: term.trim().length >= 1,
  });

  if (value) {
    return (
      <div className="flex items-center justify-between rounded-md border border-rule-strong bg-surface px-3 py-2 text-sm">
        <span className="truncate">{value.label}</span>
        <button type="button" className="shrink-0 text-xs text-accent" onClick={() => onPick(null)}>Đổi</button>
      </div>
    );
  }
  return (
    <div>
      <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Khách hàng: tìm tên / MRN / SĐT…" className="h-9" />
      {term.trim().length >= 1 && (
        <div className="mt-1 max-h-44 overflow-auto rounded-md border border-rule">
          {search.isPending ? (
            <p className="px-3 py-2 text-xs text-ink-soft">Đang tìm…</p>
          ) : search.data && search.data.data.length > 0 ? (
            search.data.data.map((p) => (
              <button key={p.id} type="button" onClick={() => { onPick({ id: p.id, label: `${fullName(p)} · ${p.mrn}` }); setTerm(''); }}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-surface-sunk">
                <span className="truncate font-medium">{fullName(p)}</span>
                <span className="tabular shrink-0 text-xs text-ink-faint">{p.mrn}</span>
              </button>
            ))
          ) : (
            <p className="px-3 py-2 text-xs text-ink-soft">Không tìm thấy.</p>
          )}
        </div>
      )}
    </div>
  );
}
