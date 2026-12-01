import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  fetchVouchers, createVoucher, setVoucherActive, voucherValueLabel,
  DISCOUNT_TYPE_VI, type CreateVoucherBody,
} from '../lib/vouchers';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Badge, Button, Field, Input, Skeleton } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { DialogShell } from '../components/DialogShell';

const sel = 'h-10 w-full rounded-md border border-rule-strong bg-surface px-2 text-sm text-ink';

export function VouchersPage() {
  const canManage = useAuthStore((s) => s.can)('voucher:manage');
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);

  const { data, isPending, isError, error } = useQuery({ queryKey: ['vouchers'], queryFn: fetchVouchers });
  const toggle = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => setVoucherActive(id, active),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['vouchers'] }); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        title="Voucher"
        meta="Mã giảm giá theo chiến dịch — áp vào đơn ở màn Thu ngân"
        action={canManage ? <Button onClick={() => setCreating(true)}>Tạo voucher</Button> : undefined}
      />

      {isError && <Alert>{getErrorMessage(error)}</Alert>}
      {isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : data && data.length > 0 ? (
        <section className="plate overflow-hidden">
          <div className="divide-y divide-rule">
            {data.map((v) => (
              <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="tabular font-medium text-accent">{v.code}</span>
                    <Badge tone="neutral">{DISCOUNT_TYPE_VI[v.discountType] ?? v.discountType}</Badge>
                    <span className="tabular font-medium">{voucherValueLabel(v)}</span>
                    {!v.active && <Badge tone="danger">Đã tắt</Badge>}
                  </div>
                  <div className="mt-0.5 text-xs text-ink-faint">
                    {v.campaign ? `${v.campaign} · ` : ''}
                    {v.minOrderVnd > 0 ? `đơn tối thiểu ${v.minOrderVnd.toLocaleString('vi-VN')}₫ · ` : ''}
                    đã dùng {v.usedCount}{v.usageLimit ? `/${v.usageLimit}` : ''}
                    {v.validTo ? ` · hạn ${v.validTo}` : ''}
                  </div>
                </div>
                {canManage && (
                  <Button variant="ghost" className="h-8 px-3 text-xs" loading={toggle.isPending}
                    onClick={() => toggle.mutate({ id: v.id, active: !v.active })}>
                    {v.active ? 'Tắt' : 'Bật'}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </section>
      ) : (
        <p className="py-10 text-center text-sm text-ink-soft">Chưa có voucher nào.</p>
      )}

      {creating && <CreateDialog onClose={() => setCreating(false)} />}
    </div>
  );
}

function CreateDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [discountType, setDiscountType] = useState<'percent' | 'fixed'>('percent');
  const [f, setF] = useState<Record<string, string>>({ percent: '10', minOrderVnd: '0' });
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const num = (k: string) => (f[k] && f[k].trim() ? Number(f[k]) : undefined);

  const create = useMutation({
    mutationFn: () => {
      const body: CreateVoucherBody = {
        discountType,
        code: f.code?.trim() || undefined,
        campaign: f.campaign?.trim() || undefined,
        minOrderVnd: num('minOrderVnd') ?? 0,
        validFrom: f.validFrom || undefined,
        validTo: f.validTo || undefined,
        usageLimit: num('usageLimit'),
        perPatientLimit: num('perPatientLimit'),
        ...(discountType === 'percent'
          ? { percent: num('percent'), maxDiscountVnd: num('maxDiscountVnd') }
          : { amountVnd: num('amountVnd') }),
      };
      return createVoucher(body);
    },
    onSuccess: () => { toast.success('Đã tạo voucher'); void qc.invalidateQueries({ queryKey: ['vouchers'] }); onClose(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const valid = discountType === 'percent' ? !!num('percent') : !!num('amountVnd');

  return (
    <DialogShell eyebrow="Voucher mới" title="Tạo voucher" onClose={onClose} maxWidth="max-w-lg">
      <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); if (valid) create.mutate(); }}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Mã (bỏ trống = tự sinh)"><Input value={f.code ?? ''} onChange={(e) => set('code', e.target.value)} placeholder="VC-..." /></Field>
          <Field label="Chiến dịch"><Input value={f.campaign ?? ''} onChange={(e) => set('campaign', e.target.value)} /></Field>
        </div>
        <Field label="Loại giảm">
          <select value={discountType} onChange={(e) => setDiscountType(e.target.value as 'percent' | 'fixed')} className={sel}>
            <option value="percent">Phần trăm</option>
            <option value="fixed">Số tiền</option>
          </select>
        </Field>
        {discountType === 'percent' ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Phần trăm (%) *"><Input inputMode="numeric" value={f.percent ?? ''} onChange={(e) => set('percent', e.target.value.replace(/[^\d]/g, ''))} /></Field>
            <Field label="Giảm tối đa (₫)"><Input inputMode="numeric" value={f.maxDiscountVnd ?? ''} onChange={(e) => set('maxDiscountVnd', e.target.value.replace(/[^\d]/g, ''))} /></Field>
          </div>
        ) : (
          <Field label="Số tiền giảm (₫) *"><Input inputMode="numeric" value={f.amountVnd ?? ''} onChange={(e) => set('amountVnd', e.target.value.replace(/[^\d]/g, ''))} /></Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Đơn tối thiểu (₫)"><Input inputMode="numeric" value={f.minOrderVnd ?? ''} onChange={(e) => set('minOrderVnd', e.target.value.replace(/[^\d]/g, ''))} /></Field>
          <Field label="Giới hạn lượt dùng"><Input inputMode="numeric" value={f.usageLimit ?? ''} onChange={(e) => set('usageLimit', e.target.value.replace(/[^\d]/g, ''))} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Từ ngày"><Input type="date" value={f.validFrom ?? ''} onChange={(e) => set('validFrom', e.target.value)} /></Field>
          <Field label="Đến ngày"><Input type="date" value={f.validTo ?? ''} onChange={(e) => set('validTo', e.target.value)} /></Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button type="submit" loading={create.isPending} disabled={!valid}>Tạo</Button>
        </div>
      </form>
    </DialogShell>
  );
}
