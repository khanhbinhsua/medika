import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  fetchCampaigns, createCampaign, setCampaignStatus, fetchTasks, addTask, updateTask, logCall, fetchTelesaleStaff,
  OUTCOME_VI, TASK_STATUS_VI, OUTCOMES, type Campaign, type TelesaleTask,
} from '../lib/telesale';
import { fetchPatients, fullName } from '../lib/patients';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Badge, Button, Field, Input, Skeleton, cx } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { DialogShell } from '../components/DialogShell';

const sel = 'h-9 w-full rounded-md border border-rule-strong bg-surface px-2 text-sm text-ink';

export function TelesalePage() {
  const canManage = useAuthStore((s) => s.can)('telesale:manage');
  const [view, setView] = useState<'mine' | 'campaigns'>('mine');
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader title="Telesale" meta="Chiến dịch gọi điện · đầu việc · nhật ký cuộc gọi · nhắc gọi lại" />
      <div className="flex items-center gap-2">
        <Seg active={view === 'mine'} onClick={() => setView('mine')}>Việc của tôi</Seg>
        <Seg active={view === 'campaigns'} onClick={() => setView('campaigns')}>Chiến dịch</Seg>
      </div>
      {view === 'mine' ? <MyTasksView canManage={canManage} /> : <CampaignsView canManage={canManage} />}
    </div>
  );
}

function Seg({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className={cx('rounded-md px-3 py-1.5 text-xs font-medium', active ? 'bg-accent text-white' : 'bg-surface-sunk text-ink-soft hover:text-ink')}>{children}</button>;
}

function TaskRow({ t, canManage, onCall }: { t: TelesaleTask; canManage: boolean; onCall: (t: TelesaleTask) => void }) {
  const qc = useQueryClient();
  const staff = useQuery({ queryKey: ['telesale-staff'], queryFn: fetchTelesaleStaff, enabled: canManage });
  const assign = useMutation({
    mutationFn: (uid: string | null) => updateTask(t.id, { assignedTo: uid }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['telesale-tasks'] }); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const overdue = t.callbackAt && new Date(t.callbackAt) <= new Date() && t.status !== 'done';
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/benh-nhan/${t.patientId}`} className="tabular font-medium text-accent hover:underline">{t.patientMrn}</Link>
          <Badge tone={t.status === 'done' ? 'ok' : t.status === 'in_progress' ? 'warn' : 'neutral'}>{TASK_STATUS_VI[t.status] ?? t.status}</Badge>
          {t.converted && <Badge tone="ok">Đã chốt</Badge>}
          {t.outcome && <span className="text-xs text-ink-soft">{OUTCOME_VI[t.outcome] ?? t.outcome}</span>}
        </div>
        <div className="mt-0.5 text-xs text-ink-faint">
          {t.campaignName ? `${t.campaignName} · ` : ''}
          {t.assigneeName ? `NV: ${t.assigneeName}` : 'chưa giao'}
          {t.callbackAt ? <span className={cx('ml-1', overdue && 'font-medium text-danger')}> · hẹn {new Date(t.callbackAt).toLocaleString('vi-VN')}</span> : ''}
        </div>
      </div>
      <div className="flex items-center gap-2">
        {canManage && (
          <select value={t.assignedTo ?? ''} onChange={(e) => assign.mutate(e.target.value || null)} className="h-8 rounded-md border border-rule-strong bg-surface px-1.5 text-xs text-ink">
            <option value="">— Giao —</option>
            {staff.data?.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
          </select>
        )}
        {canManage && t.status !== 'done' && <Button className="h-8 px-3 text-xs" onClick={() => onCall(t)}>Ghi cuộc gọi</Button>}
      </div>
    </div>
  );
}

function MyTasksView({ canManage }: { canManage: boolean }) {
  const tasks = useQuery({ queryKey: ['telesale-tasks', 'mine'], queryFn: () => fetchTasks({ mine: true }) });
  const [calling, setCalling] = useState<TelesaleTask | null>(null);
  const active = (tasks.data ?? []).filter((t) => t.status !== 'done');
  const done = (tasks.data ?? []).filter((t) => t.status === 'done');

  if (tasks.isError) return <Alert>{getErrorMessage(tasks.error)}</Alert>;
  if (tasks.isPending) return <Skeleton className="h-48 w-full" />;
  if ((tasks.data ?? []).length === 0) return <p className="py-10 text-center text-sm text-ink-soft">Bạn chưa được giao đầu việc gọi nào.</p>;

  return (
    <section className="space-y-4">
      {active.length > 0 && <div className="plate divide-y divide-rule">{active.map((t) => <TaskRow key={t.id} t={t} canManage={canManage} onCall={setCalling} />)}</div>}
      {done.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-ink-soft">Đã xong ({done.length})</summary>
          <div className="plate mt-2 divide-y divide-rule opacity-70">{done.map((t) => <TaskRow key={t.id} t={t} canManage={canManage} onCall={setCalling} />)}</div>
        </details>
      )}
      {calling && <CallDialog task={calling} onClose={() => setCalling(null)} />}
    </section>
  );
}

function CallDialog({ task, onClose }: { task: TelesaleTask; onClose: () => void }) {
  const qc = useQueryClient();
  const [outcome, setOutcome] = useState('answered');
  const [note, setNote] = useState('');
  const [callbackAt, setCallbackAt] = useState('');
  const save = useMutation({
    mutationFn: () => logCall(task.id, { outcome, note: note.trim() || undefined, callbackAt: outcome === 'callback' && callbackAt ? new Date(callbackAt).toISOString() : undefined }),
    onSuccess: () => { toast.success('Đã ghi cuộc gọi'); void qc.invalidateQueries({ queryKey: ['telesale-tasks'] }); void qc.invalidateQueries({ queryKey: ['telesale-campaigns'] }); onClose(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  return (
    <DialogShell eyebrow={`Khách ${task.patientMrn}`} title="Ghi cuộc gọi" onClose={onClose} maxWidth="max-w-md">
      <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); if (outcome !== 'callback' || callbackAt) save.mutate(); }}>
        <Field label="Kết quả">
          <select value={outcome} onChange={(e) => setOutcome(e.target.value)} className={sel}>
            {OUTCOMES.map((o) => <option key={o} value={o}>{OUTCOME_VI[o]}</option>)}
          </select>
        </Field>
        {outcome === 'callback' && (
          <Field label="Hẹn gọi lại *"><Input type="datetime-local" value={callbackAt} onChange={(e) => setCallbackAt(e.target.value)} /></Field>
        )}
        <Field label="Ghi chú"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button type="submit" loading={save.isPending} disabled={outcome === 'callback' && !callbackAt}>Lưu</Button>
        </div>
      </form>
    </DialogShell>
  );
}

function CampaignsView({ canManage }: { canManage: boolean }) {
  const campaigns = useQuery({ queryKey: ['telesale-campaigns'], queryFn: fetchCampaigns });
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<Campaign | null>(null);

  return (
    <section className="space-y-4">
      {canManage && <div className="flex justify-end"><Button onClick={() => setCreating(true)}>Tạo chiến dịch</Button></div>}
      {campaigns.isError && <Alert>{getErrorMessage(campaigns.error)}</Alert>}
      {campaigns.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : campaigns.data && campaigns.data.length > 0 ? (
        <div className="space-y-2">
          {campaigns.data.map((c) => {
            const pct = c.total > 0 ? Math.round((c.done / c.total) * 100) : 0;
            const conv = c.total > 0 ? Math.round((c.converted / c.total) * 100) : 0;
            return (
              <button key={c.id} type="button" onClick={() => setOpenId(c)} className="plate float-1 block w-full p-4 text-left hover:bg-surface-sunk">
                <div className="flex items-center justify-between gap-2">
                  <div><span className="tabular text-xs text-ink-faint">{c.code}</span> <span className="font-medium">{c.name}</span> {c.status === 'closed' && <Badge tone="neutral">Đã đóng</Badge>}</div>
                  <div className="text-xs text-ink-soft">{c.done}/{c.total} xong · chốt {c.converted} ({conv}%)</div>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-sunk"><div className="h-full bg-accent" style={{ width: `${pct}%` }} /></div>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="py-10 text-center text-sm text-ink-soft">Chưa có chiến dịch nào.</p>
      )}
      {creating && <CreateCampaignDialog onClose={() => setCreating(false)} />}
      {openId && <CampaignDialog campaign={openId} canManage={canManage} onClose={() => setOpenId(null)} />}
    </section>
  );
}

function CreateCampaignDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const create = useMutation({
    mutationFn: () => createCampaign({ name: name.trim(), description: desc.trim() || undefined }),
    onSuccess: () => { toast.success('Đã tạo chiến dịch'); void qc.invalidateQueries({ queryKey: ['telesale-campaigns'] }); onClose(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  return (
    <DialogShell eyebrow="Chiến dịch mới" title="Tạo chiến dịch telesale" onClose={onClose} maxWidth="max-w-md">
      <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate(); }}>
        <Field label="Tên chiến dịch *"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Mô tả"><Input value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button type="submit" loading={create.isPending} disabled={!name.trim()}>Tạo</Button>
        </div>
      </form>
    </DialogShell>
  );
}

function CampaignDialog({ campaign, canManage, onClose }: { campaign: Campaign; canManage: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const tasks = useQuery({ queryKey: ['telesale-tasks', campaign.id], queryFn: () => fetchTasks({ campaignId: campaign.id }) });
  const [calling, setCalling] = useState<TelesaleTask | null>(null);
  const [q, setQ] = useState('');
  const results = useQuery({ queryKey: ['telesale-add-search', q], queryFn: () => fetchPatients({ page: 1, pageSize: 6, q: q.trim() }), enabled: q.trim().length >= 1 });
  const add = useMutation({
    mutationFn: (patientId: string) => addTask({ campaignId: campaign.id, patientId }),
    onSuccess: () => { setQ(''); void qc.invalidateQueries({ queryKey: ['telesale-tasks', campaign.id] }); void qc.invalidateQueries({ queryKey: ['telesale-campaigns'] }); toast.success('Đã thêm khách'); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const close = useMutation({
    mutationFn: () => setCampaignStatus(campaign.id, campaign.status === 'active' ? 'closed' : 'active'),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['telesale-campaigns'] }); onClose(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <DialogShell eyebrow={campaign.code} title={campaign.name} onClose={onClose} maxWidth="max-w-2xl">
      <div className="space-y-4 p-5">
        {canManage && campaign.status === 'active' && (
          <div>
            <Field label="Thêm khách vào chiến dịch (tên / MRN)">
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm khách…" />
            </Field>
            {q.trim().length >= 1 && (
              <div className="mt-1 max-h-44 divide-y divide-rule overflow-y-auto rounded-md border border-rule">
                {results.isPending ? <div className="p-2 text-xs text-ink-soft">Đang tìm…</div>
                  : results.data && results.data.data.length > 0 ? results.data.data.map((p) => (
                    <button key={p.id} type="button" onClick={() => add.mutate(p.id)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-surface-sunk">
                      <span className="font-medium">{fullName(p)}</span><span className="tabular text-xs text-ink-faint">{p.mrn}</span>
                    </button>
                  )) : <div className="p-2 text-xs text-ink-soft">Không tìm thấy.</div>}
              </div>
            )}
          </div>
        )}
        {tasks.isPending ? <Skeleton className="h-40" /> : tasks.data && tasks.data.length > 0 ? (
          <div className="divide-y divide-rule rounded-lg border border-rule">{tasks.data.map((t) => <TaskRow key={t.id} t={t} canManage={canManage} onCall={setCalling} />)}</div>
        ) : <p className="py-6 text-center text-sm text-ink-soft">Chưa có khách trong chiến dịch.</p>}
        {canManage && (
          <div className="flex justify-end border-t border-rule pt-3">
            <Button variant="ghost" className="h-8 px-3 text-xs" loading={close.isPending} onClick={() => close.mutate()}>{campaign.status === 'active' ? 'Đóng chiến dịch' : 'Mở lại'}</Button>
          </div>
        )}
      </div>
      {calling && <CallDialog task={calling} onClose={() => setCalling(null)} />}
    </DialogShell>
  );
}
