import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { fetchPatientReferral, setPatientReferral, clearPatientReferral, fetchReferrers } from '../lib/commission';
import { fetchPatients, fullName, type Patient } from '../lib/patients';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Badge, Button, Field, Input } from './ui';

const sel = 'h-9 w-full rounded-md border border-rule-strong bg-surface px-2 text-sm text-ink';

export function ReferralCard({ patientId }: { patientId: string }) {
  const qc = useQueryClient();
  const canManage = useAuthStore((s) => s.can)('commission:manage');
  const referral = useQuery({ queryKey: ['referral', patientId], queryFn: () => fetchPatientReferral(patientId) });
  const [editing, setEditing] = useState(false);

  const invalidate = () => { void qc.invalidateQueries({ queryKey: ['referral', patientId] }); };
  const clear = useMutation({
    mutationFn: () => clearPatientReferral(patientId),
    onSuccess: () => { invalidate(); toast.success('Đã bỏ người giới thiệu'); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const r = referral.data;

  return (
    <section className="plate">
      <h2 className="field-label border-b border-rule bg-surface-sunk px-4 py-2">Người giới thiệu</h2>
      <div className="space-y-3 p-4">
        {referral.isPending ? (
          <p className="text-sm text-ink-soft">Đang tải…</p>
        ) : r ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <div className="flex items-center gap-2">
              <span className="font-medium">{r.referrerName ?? (r.kind === 'patient' ? 'Khách' : 'CTV')}</span>
              <Badge tone="neutral">{r.kind === 'patient' ? 'Khách giới thiệu' : 'CTV'}</Badge>
              {r.rewardedAt ? <Badge tone="ok">Đã thưởng</Badge> : <Badge tone="warn">Chưa thưởng</Badge>}
            </div>
            {canManage && <Button variant="ghost" className="h-7 px-2 text-xs" loading={clear.isPending} onClick={() => clear.mutate()}>Bỏ</Button>}
          </div>
        ) : (
          <p className="text-sm text-ink-soft">Chưa gán người giới thiệu.</p>
        )}

        {canManage && !r && (
          editing ? (
            <ReferralForm patientId={patientId} onDone={() => { setEditing(false); invalidate(); }} onCancel={() => setEditing(false)} />
          ) : (
            <Button variant="ghost" className="h-8 px-3 text-xs" onClick={() => setEditing(true)}>Gán người giới thiệu</Button>
          )
        )}
      </div>
    </section>
  );
}

function ReferralForm({ patientId, onDone, onCancel }: { patientId: string; onDone: () => void; onCancel: () => void }) {
  const [kind, setKind] = useState<'patient' | 'external'>('patient');
  const [q, setQ] = useState('');
  const [target, setTarget] = useState<Patient | null>(null);
  const [referrerId, setReferrerId] = useState('');

  const results = useQuery({
    queryKey: ['referral-search', q],
    queryFn: () => fetchPatients({ page: 1, pageSize: 8, q: q.trim() }),
    enabled: kind === 'patient' && q.trim().length >= 1 && !target,
  });
  const referrers = useQuery({ queryKey: ['referrers-active'], queryFn: () => fetchReferrers(false), enabled: kind === 'external' });

  const save = useMutation({
    mutationFn: () => setPatientReferral(patientId, kind === 'patient' ? { kind, referrerPatientId: target!.id } : { kind, referrerId }),
    onSuccess: () => { toast.success('Đã gán người giới thiệu'); onDone(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const valid = kind === 'patient' ? !!target : !!referrerId;

  return (
    <div className="space-y-3 rounded-lg border border-rule p-3">
      <Field label="Loại người giới thiệu">
        <select value={kind} onChange={(e) => { setKind(e.target.value as 'patient' | 'external'); setTarget(null); setReferrerId(''); }} className={sel}>
          <option value="patient">Khách giới thiệu</option>
          <option value="external">Cộng tác viên (CTV)</option>
        </select>
      </Field>

      {kind === 'patient' ? (
        target ? (
          <div className="flex items-center justify-between rounded-lg border border-rule bg-surface-sunk px-3 py-2 text-sm">
            <span><span className="font-medium">{fullName(target)}</span> <span className="tabular text-xs text-ink-faint">{target.mrn}</span></span>
            <button type="button" className="text-xs text-accent hover:underline" onClick={() => setTarget(null)}>Đổi</button>
          </div>
        ) : (
          <Field label="Tìm khách giới thiệu (tên / MRN)">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nhập tên hoặc MRN…" />
            {q.trim().length >= 1 && (
              <div className="mt-1 max-h-44 divide-y divide-rule overflow-y-auto rounded-md border border-rule">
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
        )
      ) : (
        <Field label="Chọn CTV">
          <select value={referrerId} onChange={(e) => setReferrerId(e.target.value)} className={sel}>
            <option value="">— Chọn —</option>
            {referrers.data?.map((rf) => <option key={rf.id} value={rf.id}>{rf.name}{rf.phone ? ` · ${rf.phone}` : ''}</option>)}
          </select>
        </Field>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" className="h-8 px-3 text-xs" onClick={onCancel}>Huỷ</Button>
        <Button className="h-8 px-3 text-xs" loading={save.isPending} disabled={!valid} onClick={() => save.mutate()}>Lưu</Button>
      </div>
    </div>
  );
}
