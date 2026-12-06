import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { fetchAllBranches, fetchBranchPrices, setBranchPrice } from '../lib/branches';
import { fetchIpConfig, addIpEntry, deleteIpEntry, setIpRestriction } from '../lib/security';
import { getErrorMessage } from '../lib/api-client';
import { Alert, Badge, Button, Field, Input, MoneyInput, Skeleton, cx } from '../components/ui';
import { PageHeader } from '../components/PageHeader';

const sel = 'h-10 rounded-md border border-rule-strong bg-surface px-2 text-sm text-ink';
const fmt = (n: number) => n.toLocaleString('vi-VN') + '₫';

export function ChainSecurityPage() {
  const [tab, setTab] = useState<'prices' | 'ip'>('prices');
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader title="Chuỗi & Bảo mật" meta="Giá dịch vụ theo chi nhánh · giới hạn truy cập theo IP" />
      <div className="flex gap-1.5">
        {([['prices', 'Giá theo chi nhánh'], ['ip', 'Giới hạn IP']] as [typeof tab, string][]).map(([v, label]) => (
          <button
            key={v}
            type="button"
            onClick={() => setTab(v)}
            className={cx('rounded-md border px-3 py-1 text-xs font-medium', tab === v ? 'border-accent text-accent' : 'border-rule-strong text-ink-soft hover:bg-surface-sunk')}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'prices' ? <PricesTab /> : <IpTab />}
    </div>
  );
}

function PricesTab() {
  const qc = useQueryClient();
  const branches = useQuery({ queryKey: ['branches-all'], queryFn: fetchAllBranches });
  const [branchId, setBranchId] = useState('');
  const bId = branchId || branches.data?.find((b) => b.isDefault)?.id || branches.data?.[0]?.id || '';
  const prices = useQuery({ queryKey: ['branch-prices', bId], queryFn: () => fetchBranchPrices(bId), enabled: !!bId });
  const [draft, setDraft] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: (v: { serviceId: string; priceVnd: number | null }) => setBranchPrice(bId, v.serviceId, v.priceVnd),
    onSuccess: () => { toast.success('Đã lưu giá'); setDraft({}); void qc.invalidateQueries({ queryKey: ['branch-prices', bId] }); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <section className="space-y-4">
      <Field label="Chi nhánh">
        <select value={bId} onChange={(e) => { setBranchId(e.target.value); setDraft({}); }} className={sel}>
          {(branches.data ?? []).map((b) => (
            <option key={b.id} value={b.id}>{b.name}{b.isDefault ? ' (mặc định)' : ''}</option>
          ))}
        </select>
      </Field>
      <p className="text-xs text-ink-soft">Để trống = dùng giá gốc. Nhập giá riêng để đè giá dịch vụ tại chi nhánh này (áp khi tạo đơn ở chi nhánh đó).</p>

      {prices.isError && <Alert>{getErrorMessage(prices.error)}</Alert>}
      {prices.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : prices.data && prices.data.length > 0 ? (
        <div className="plate divide-y divide-rule">
          {prices.data.map((p) => {
            const val = draft[p.serviceId];
            const dirty = val !== undefined && val !== (p.overrideVnd != null ? String(p.overrideVnd) : '');
            return (
              <div key={p.serviceId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-[10rem]">
                  <span className="font-medium">{p.name}</span>
                  <div className="text-xs text-ink-faint">Giá gốc {fmt(p.basePriceVnd)}{p.overrideVnd != null && <> · <span className="text-accent">đè {fmt(p.overrideVnd)}</span></>}</div>
                </div>
                <div className="flex items-center gap-2">
                  <MoneyInput
                    value={val ?? (p.overrideVnd != null ? String(p.overrideVnd) : '')}
                    onValueChange={(d) => setDraft((prev) => ({ ...prev, [p.serviceId]: d }))}
                    placeholder="giá gốc"
                    className="h-9 w-32 text-right"
                  />
                  <Button className="h-9 px-3 text-xs" loading={save.isPending} disabled={!dirty}
                    onClick={() => save.mutate({ serviceId: p.serviceId, priceVnd: val ? Number(val) : null })}>
                    Lưu
                  </Button>
                  {p.overrideVnd != null && (
                    <Button variant="ghost" className="h-9 px-2 text-xs" onClick={() => save.mutate({ serviceId: p.serviceId, priceVnd: null })}>
                      Xoá đè
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="py-10 text-center text-sm text-ink-soft">Chưa có dịch vụ nào.</p>
      )}
    </section>
  );
}

function IpTab() {
  const qc = useQueryClient();
  const cfg = useQuery({ queryKey: ['ip-config'], queryFn: fetchIpConfig });
  const [value, setValue] = useState('');
  const [label, setLabel] = useState('');
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['ip-config'] });
  const onErr = (e: unknown) => toast.error(getErrorMessage(e));

  const add = useMutation({ mutationFn: () => addIpEntry(value.trim(), label.trim() || undefined), onSuccess: () => { toast.success('Đã thêm IP'); setValue(''); setLabel(''); invalidate(); }, onError: onErr });
  const del = useMutation({ mutationFn: (id: string) => deleteIpEntry(id), onSuccess: () => { toast.success('Đã xoá'); invalidate(); }, onError: onErr });
  const toggle = useMutation({ mutationFn: (enabled: boolean) => setIpRestriction(enabled), onSuccess: (c) => { toast.success(c.enabled ? 'Đã bật giới hạn IP' : 'Đã tắt giới hạn IP'); invalidate(); }, onError: onErr });

  if (cfg.isError) return <Alert>{getErrorMessage(cfg.error)}</Alert>;
  if (cfg.isPending || !cfg.data) return <Skeleton className="h-48 w-full" />;
  const c = cfg.data;

  return (
    <section className="space-y-4">
      <div className="plate flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="field-label">Giới hạn truy cập theo IP</span>
            <Badge tone={c.enabled ? 'ok' : 'neutral'}>{c.enabled ? 'Đang bật' : 'Đang tắt'}</Badge>
          </div>
          <p className="mt-1 text-xs text-ink-soft">
            Khi bật, nhân viên chỉ truy cập được từ các IP trong danh sách. IP của bạn:{' '}
            <span className="tabular text-ink">{c.yourIp || '—'}</span>{' '}
            {c.yourIpAllowed ? <Badge tone="ok">trong danh sách</Badge> : <Badge tone="warn">ngoài danh sách</Badge>}
          </p>
        </div>
        <Button
          variant={c.enabled ? 'ghost' : 'primary'}
          loading={toggle.isPending}
          onClick={() => toggle.mutate(!c.enabled)}
        >
          {c.enabled ? 'Tắt giới hạn' : 'Bật giới hạn'}
        </Button>
      </div>

      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim()) add.mutate(); }}>
        <Field label="IP hoặc dải CIDR *"><Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="vd 203.0.113.5 hoặc 203.0.113.0/24" /></Field>
        <Field label="Ghi chú"><Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="vd Văn phòng" /></Field>
        <Button className="h-10" loading={add.isPending} disabled={!value.trim()}>Thêm IP</Button>
      </form>

      {c.entries.length > 0 ? (
        <div className="plate divide-y divide-rule">
          {c.entries.map((e) => (
            <div key={e.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm">
              <div>
                <span className="tabular font-medium">{e.value}</span>
                {e.label && <span className="ml-2 text-xs text-ink-faint">{e.label}</span>}
              </div>
              <Button variant="ghost" className="h-7 px-2 text-xs" loading={del.isPending} onClick={() => del.mutate(e.id)}>Xoá</Button>
            </div>
          ))}
        </div>
      ) : (
        <p className="py-6 text-center text-sm text-ink-soft">Chưa có IP nào. Thêm IP của bạn trước khi bật để tránh tự khóa.</p>
      )}
    </section>
  );
}
