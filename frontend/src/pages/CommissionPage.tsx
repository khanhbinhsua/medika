import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  fetchRates, saveRates, fetchEntries, markEntryPaid, fetchCommissionReport, exportCommissionCsv,
  fetchSettings, saveSettings, fetchReferrers, createReferrer, updateReferrer,
  COMMISSION_KIND_VI, COMMISSION_STATUS_VI, type Rate, type Referrer,
} from '../lib/commission';
import { vnd } from '../lib/billing';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Badge, Button, Field, Input, Skeleton, cx } from '../components/ui';
import { PageHeader } from '../components/PageHeader';

const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 7)}-01`;

export function CommissionPage() {
  const canManage = useAuthStore((s) => s.can)('commission:manage');
  const [view, setView] = useState<'entries' | 'report' | 'rates' | 'referral'>('entries');

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader title="Hoa hồng & Giới thiệu" meta="Hoa hồng nhân viên theo doanh thu · thưởng người giới thiệu · đối soát & chi trả" />
      <div className="flex flex-wrap items-center gap-2">
        <Seg active={view === 'entries'} onClick={() => setView('entries')}>Sổ hoa hồng</Seg>
        <Seg active={view === 'report'} onClick={() => setView('report')}>Báo cáo</Seg>
        {canManage && <Seg active={view === 'rates'} onClick={() => setView('rates')}>Mức hoa hồng</Seg>}
        {canManage && <Seg active={view === 'referral'} onClick={() => setView('referral')}>Giới thiệu & CTV</Seg>}
      </div>
      {view === 'entries' && <EntriesView canManage={canManage} />}
      {view === 'report' && <ReportView />}
      {view === 'rates' && canManage && <RatesView />}
      {view === 'referral' && canManage && <ReferralView />}
    </div>
  );
}

function ReferralView() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['commission-settings'], queryFn: fetchSettings });
  const referrers = useQuery({ queryKey: ['referrers-all'], queryFn: () => fetchReferrers(true) });
  const [rate, setRate] = useState<string | null>(null);
  const [nf, setNf] = useState<Record<string, string>>({});

  const saveRate = useMutation({
    mutationFn: () => saveSettings(Number(rate)),
    onSuccess: () => { toast.success('Đã lưu tỉ lệ thưởng'); setRate(null); void qc.invalidateQueries({ queryKey: ['commission-settings'] }); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const addRef = useMutation({
    mutationFn: () => createReferrer({ name: nf.name!.trim(), phone: nf.phone?.trim() || undefined, note: nf.note?.trim() || undefined }),
    onSuccess: () => { toast.success('Đã thêm CTV'); setNf({}); void qc.invalidateQueries({ queryKey: ['referrers-all'] }); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const toggle = useMutation({
    mutationFn: (r: Referrer) => updateReferrer(r.id, { name: r.name, phone: r.phone ?? undefined, note: r.note ?? undefined, active: !r.active }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['referrers-all'] }); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const rateVal = rate ?? (settings.data ? String(settings.data.referralRatePct) : '');

  return (
    <section className="space-y-5">
      <div className="plate space-y-2 p-4">
        <div className="field-label">Tỉ lệ thưởng giới thiệu</div>
        <p className="text-xs text-ink-soft">% trên doanh thu đơn đầu tiên người được giới thiệu thanh toán. Khách giới thiệu → cộng ví; CTV → ghi sổ hoa hồng.</p>
        <div className="flex items-center gap-2">
          <Input inputMode="decimal" value={rateVal} onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ''))} className="h-9 w-24 text-right" disabled={settings.isPending} />
          <span className="text-sm text-ink-soft">%</span>
          <Button className="h-9 px-3 text-xs" loading={saveRate.isPending} disabled={rate === null} onClick={() => saveRate.mutate()}>Lưu</Button>
        </div>
      </div>

      <div className="space-y-2">
        <div className="field-label">Cộng tác viên (người giới thiệu ngoài)</div>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (nf.name?.trim()) addRef.mutate(); }}>
          <Field label="Tên CTV *"><Input value={nf.name ?? ''} onChange={(e) => setNf((p) => ({ ...p, name: e.target.value }))} /></Field>
          <Field label="SĐT"><Input value={nf.phone ?? ''} onChange={(e) => setNf((p) => ({ ...p, phone: e.target.value }))} /></Field>
          <Field label="Ghi chú"><Input value={nf.note ?? ''} onChange={(e) => setNf((p) => ({ ...p, note: e.target.value }))} /></Field>
          <Button className="h-10 px-3 text-xs" loading={addRef.isPending} disabled={!nf.name?.trim()}>Thêm CTV</Button>
        </form>
        {referrers.isPending ? <Skeleton className="h-24 w-full" /> : referrers.data && referrers.data.length > 0 ? (
          <div className="plate divide-y divide-rule">
            {referrers.data.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm">
                <div>
                  <span className="font-medium">{r.name}</span>
                  {r.phone && <span className="ml-2 text-xs text-ink-faint">{r.phone}</span>}
                  {!r.active && <Badge tone="neutral">Ngừng</Badge>}
                  {r.note && <div className="text-xs text-ink-soft">{r.note}</div>}
                </div>
                <Button variant="ghost" className="h-7 px-2 text-xs" loading={toggle.isPending} onClick={() => toggle.mutate(r)}>{r.active ? 'Tắt' : 'Bật'}</Button>
              </div>
            ))}
          </div>
        ) : <p className="py-6 text-center text-sm text-ink-soft">Chưa có CTV nào.</p>}
      </div>
    </section>
  );
}

function Seg({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cx('rounded-md px-3 py-1.5 text-xs font-medium', active ? 'bg-accent text-white' : 'bg-surface-sunk text-ink-soft hover:text-ink')}>{children}</button>
  );
}

function EntriesView({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [status, setStatus] = useState('');
  const entries = useQuery({ queryKey: ['commission-entries', from, to, status], queryFn: () => fetchEntries({ from, to, status: status || undefined }) });
  const pay = useMutation({
    mutationFn: (id: string) => markEntryPaid(id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['commission-entries'] }); toast.success('Đã đánh dấu đã chi'); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const pending = (entries.data ?? []).filter((e) => e.status === 'pending').reduce((s, e) => s + e.amountVnd, 0);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Từ ngày"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Đến ngày"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Trạng thái">
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="h-10 rounded-md border border-rule-strong bg-surface px-2 text-sm text-ink">
            <option value="">Tất cả</option>
            <option value="pending">Chờ chi</option>
            <option value="paid">Đã chi</option>
          </select>
        </Field>
        <div className="ml-auto text-sm text-ink-soft">Chờ chi: <span className="tabular font-semibold text-danger">{vnd(pending)}</span></div>
      </div>
      {entries.isError && <Alert>{getErrorMessage(entries.error)}</Alert>}
      {entries.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : entries.data && entries.data.length > 0 ? (
        <div className="plate overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-rule text-left text-xs text-ink-soft">
                <th className="px-3 py-2 font-medium">Ngày</th>
                <th className="px-3 py-2 font-medium">Người nhận</th>
                <th className="px-3 py-2 font-medium">Loại</th>
                <th className="px-3 py-2 font-medium">Đơn</th>
                <th className="px-3 py-2 text-right font-medium">Cơ sở</th>
                <th className="px-3 py-2 text-right font-medium">%</th>
                <th className="px-3 py-2 text-right font-medium">Hoa hồng</th>
                <th className="px-3 py-2 font-medium">Trạng thái</th>
                {canManage && <th className="px-3 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {entries.data.map((e) => (
                <tr key={e.id}>
                  <td className="tabular px-3 py-2 text-xs text-ink-faint">{new Date(e.createdAt).toLocaleDateString('vi-VN')}</td>
                  <td className="px-3 py-2">{e.earnerName ?? '—'}</td>
                  <td className="px-3 py-2"><Badge tone="neutral">{COMMISSION_KIND_VI[e.kind] ?? e.kind}</Badge></td>
                  <td className="tabular px-3 py-2 text-xs text-accent">{e.orderCode ?? '—'}</td>
                  <td className="tabular px-3 py-2 text-right text-ink-soft">{vnd(e.baseVnd)}</td>
                  <td className="tabular px-3 py-2 text-right">{e.ratePct}%</td>
                  <td className="tabular px-3 py-2 text-right font-medium">{vnd(e.amountVnd)}</td>
                  <td className="px-3 py-2"><Badge tone={e.status === 'paid' ? 'ok' : 'warn'}>{COMMISSION_STATUS_VI[e.status] ?? e.status}</Badge></td>
                  {canManage && (
                    <td className="px-3 py-2 text-right">
                      {e.status === 'pending' && <Button variant="ghost" className="h-7 px-2 text-xs" loading={pay.isPending} onClick={() => pay.mutate(e.id)}>Đã chi</Button>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="py-10 text-center text-sm text-ink-soft">Chưa có khoản hoa hồng nào trong kỳ.</p>
      )}
    </section>
  );
}

function ReportView() {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [exporting, setExporting] = useState(false);
  const report = useQuery({ queryKey: ['commission-report', from, to], queryFn: () => fetchCommissionReport(from, to) });
  const onExport = async () => {
    setExporting(true);
    try { await exportCommissionCsv(from, to); } catch (e) { toast.error(getErrorMessage(e)); } finally { setExporting(false); }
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
        <Skeleton className="h-40 w-full" />
      ) : report.data && report.data.length > 0 ? (
        <div className="plate overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-rule text-left text-xs text-ink-soft">
                <th className="px-3 py-2 font-medium">Người nhận</th>
                <th className="px-3 py-2 font-medium">Loại</th>
                <th className="px-3 py-2 text-right font-medium">Chờ chi</th>
                <th className="px-3 py-2 text-right font-medium">Đã chi</th>
                <th className="px-3 py-2 text-right font-medium">Tổng</th>
                <th className="px-3 py-2 text-right font-medium">Số khoản</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {report.data.map((r) => (
                <tr key={r.earnerKey}>
                  <td className="px-3 py-2">{r.earnerName}</td>
                  <td className="px-3 py-2"><Badge tone="neutral">{COMMISSION_KIND_VI[r.kind] ?? r.kind}</Badge></td>
                  <td className="tabular px-3 py-2 text-right text-danger">{vnd(r.pendingVnd)}</td>
                  <td className="tabular px-3 py-2 text-right text-ok">{vnd(r.paidVnd)}</td>
                  <td className="tabular px-3 py-2 text-right font-medium">{vnd(r.totalVnd)}</td>
                  <td className="tabular px-3 py-2 text-right text-ink-soft">{r.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="py-10 text-center text-sm text-ink-soft">Chưa có dữ liệu hoa hồng trong kỳ.</p>
      )}
    </section>
  );
}

function RatesView() {
  const qc = useQueryClient();
  const rates = useQuery({ queryKey: ['commission-rates'], queryFn: fetchRates });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (list: Rate[]) => saveRates(list.map((r) => ({ userId: r.id, ratePct: draft[r.id] !== undefined ? Number(draft[r.id]) : r.ratePct }))),
    onSuccess: () => { toast.success('Đã lưu mức hoa hồng'); setDraft({}); void qc.invalidateQueries({ queryKey: ['commission-rates'] }); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (rates.isError) return <Alert>{getErrorMessage(rates.error)}</Alert>;
  if (rates.isPending) return <Skeleton className="h-48 w-full" />;
  const dirty = Object.keys(draft).length > 0;

  return (
    <section className="space-y-4">
      <p className="text-sm text-ink-soft">Mức % hoa hồng áp trên doanh thu ròng của đơn mà nhân viên phụ trách. Để 0 nếu không tính.</p>
      <div className="plate divide-y divide-rule">
        {rates.data!.map((r) => (
          <div key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
            <div><span className="font-medium">{r.fullName}</span> <span className="text-xs text-ink-faint">{r.role}</span></div>
            <div className="flex items-center gap-1">
              <Input
                inputMode="decimal"
                value={draft[r.id] ?? String(r.ratePct)}
                onChange={(e) => setDraft((p) => ({ ...p, [r.id]: e.target.value.replace(/[^\d.]/g, '') }))}
                className="h-9 w-24 text-right"
              />
              <span className="text-sm text-ink-soft">%</span>
            </div>
          </div>
        ))}
      </div>
      <div className="flex justify-end">
        <Button loading={save.isPending} disabled={!dirty} onClick={() => save.mutate(rates.data!)}>Lưu mức</Button>
      </div>
    </section>
  );
}
