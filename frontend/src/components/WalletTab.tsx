import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { fetchWallet, topupWallet, transferWallet, setWalletLock, WALLET_KIND_VI } from '../lib/wallet';
import { vnd } from '../lib/billing';
import { fetchPatients, fullName, type Patient } from '../lib/patients';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Badge, Button, Field, Input, Skeleton } from './ui';
import { DialogShell } from './DialogShell';

export function WalletTab({ patientId }: { patientId: string }) {
  const qc = useQueryClient();
  const canManage = useAuthStore((s) => s.can)('wallet:manage');
  const wallet = useQuery({ queryKey: ['wallet', patientId], queryFn: () => fetchWallet(patientId) });
  const [dialog, setDialog] = useState<null | 'topup' | 'transfer'>(null);

  const invalidate = () => { void qc.invalidateQueries({ queryKey: ['wallet', patientId] }); };
  const lock = useMutation({
    mutationFn: () => setWalletLock(patientId, !wallet.data?.locked),
    onSuccess: () => { invalidate(); toast.success(wallet.data?.locked ? 'Đã mở khóa ví' : 'Đã khóa ví'); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (wallet.isError) return <Alert>{getErrorMessage(wallet.error)}</Alert>;

  const w = wallet.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rule bg-surface-sunk p-4">
        <div>
          <div className="field-label">Số dư ví</div>
          <div className="tabular mt-1 text-2xl font-semibold text-ink">{wallet.isPending ? '…' : vnd(w!.balance)}</div>
          {w?.locked && <Badge tone="danger">Đang khóa</Badge>}
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button className="h-9 px-3 text-xs" disabled={w?.locked} onClick={() => setDialog('topup')}>Nạp tiền</Button>
            <Button variant="ghost" className="h-9 px-3 text-xs" disabled={w?.locked || (w?.balance ?? 0) <= 0} onClick={() => setDialog('transfer')}>Chuyển</Button>
            <Button variant="ghost" className="h-9 px-3 text-xs" loading={lock.isPending} onClick={() => lock.mutate()}>{w?.locked ? 'Mở khóa' : 'Khóa ví'}</Button>
          </div>
        )}
      </div>

      {wallet.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : w && w.transactions.length > 0 ? (
        <div className="divide-y divide-rule rounded-lg border border-rule">
          {w.transactions.map((t) => (
            <div key={t.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
              <div className="min-w-0">
                <span className="font-medium">{WALLET_KIND_VI[t.kind] ?? t.kind}</span>
                {t.note && <span className="ml-2 text-xs text-ink-soft">{t.note}</span>}
                <div className="text-[11px] text-ink-faint">{new Date(t.createdAt).toLocaleString('vi-VN')}</div>
              </div>
              <span className={`tabular font-medium ${t.amountVnd < 0 ? 'text-danger' : 'text-ok'}`}>
                {t.amountVnd < 0 ? '−' : '+'} {vnd(Math.abs(t.amountVnd))}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="py-8 text-center text-sm text-ink-soft">Ví chưa có giao dịch nào.</p>
      )}

      {dialog === 'topup' && <TopupDialog patientId={patientId} onClose={() => setDialog(null)} onDone={invalidate} />}
      {dialog === 'transfer' && <TransferDialog patientId={patientId} balance={w?.balance ?? 0} onClose={() => setDialog(null)} onDone={invalidate} />}
    </div>
  );
}

function TopupDialog({ patientId, onClose, onDone }: { patientId: string; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [bonus, setBonus] = useState('');
  const [note, setNote] = useState('');
  const topup = useMutation({
    mutationFn: () => topupWallet(patientId, Number(amount), bonus ? Number(bonus) : 0, note.trim() || undefined),
    onSuccess: () => { toast.success('Đã nạp ví'); onDone(); onClose(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  return (
    <DialogShell eyebrow="Ví trả trước" title="Nạp tiền vào ví" onClose={onClose} maxWidth="max-w-md">
      <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); if (Number(amount) > 0) topup.mutate(); }}>
        <Field label="Số tiền nạp (₫) *"><Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} /></Field>
        <Field label="Tiền tặng kèm (₫)"><Input inputMode="numeric" value={bonus} onChange={(e) => setBonus(e.target.value.replace(/[^\d]/g, ''))} /></Field>
        <Field label="Ghi chú (vd: hình thức nạp)"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Tiền mặt / chuyển khoản…" /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button type="submit" loading={topup.isPending} disabled={!amount || Number(amount) <= 0}>Nạp</Button>
        </div>
      </form>
    </DialogShell>
  );
}

function TransferDialog({ patientId, balance, onClose, onDone }: { patientId: string; balance: number; onClose: () => void; onDone: () => void }) {
  const [q, setQ] = useState('');
  const [target, setTarget] = useState<Patient | null>(null);
  const [amount, setAmount] = useState('');

  const results = useQuery({
    queryKey: ['wallet-transfer-search', q],
    queryFn: () => fetchPatients({ page: 1, pageSize: 8, q: q.trim() }),
    enabled: q.trim().length >= 1 && !target,
  });
  const transfer = useMutation({
    mutationFn: () => transferWallet(patientId, target!.id, Number(amount)),
    onSuccess: () => { toast.success('Đã chuyển số dư'); onDone(); onClose(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <DialogShell eyebrow="Ví trả trước" title="Chuyển số dư cho khách khác" onClose={onClose} maxWidth="max-w-md">
      <div className="space-y-4 p-5">
        <p className="text-xs text-ink-soft">Số dư hiện có: <span className="tabular font-medium text-ink">{vnd(balance)}</span></p>

        {target ? (
          <div className="flex items-center justify-between rounded-lg border border-rule bg-surface-sunk px-3 py-2 text-sm">
            <span><span className="font-medium">{fullName(target)}</span> <span className="tabular text-xs text-ink-faint">{target.mrn}</span></span>
            <button type="button" className="text-xs text-accent hover:underline" onClick={() => setTarget(null)}>Đổi</button>
          </div>
        ) : (
          <Field label="Tìm khách nhận (tên / MRN)">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nhập tên hoặc MRN…" />
            {q.trim().length >= 1 && (
              <div className="mt-1 max-h-48 divide-y divide-rule overflow-y-auto rounded-md border border-rule">
                {results.isPending ? (
                  <div className="p-2 text-xs text-ink-soft">Đang tìm…</div>
                ) : results.data && results.data.data.filter((p) => p.id !== patientId).length > 0 ? (
                  results.data.data.filter((p) => p.id !== patientId).map((p) => (
                    <button key={p.id} type="button" onClick={() => { setTarget(p); setQ(''); }} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-surface-sunk">
                      <span className="font-medium">{fullName(p)}</span>
                      <span className="tabular text-xs text-ink-faint">{p.mrn}</span>
                    </button>
                  ))
                ) : (
                  <div className="p-2 text-xs text-ink-soft">Không tìm thấy khách phù hợp.</div>
                )}
              </div>
            )}
          </Field>
        )}

        <Field label="Số tiền chuyển (₫) *"><Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} /></Field>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button loading={transfer.isPending} disabled={!target || !amount || Number(amount) <= 0 || Number(amount) > balance} onClick={() => transfer.mutate()}>Chuyển</Button>
        </div>
      </div>
    </DialogShell>
  );
}
