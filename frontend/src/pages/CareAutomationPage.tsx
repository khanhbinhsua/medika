import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  listRules,
  createRule,
  updateRule,
  deleteRule,
  ruleActivity,
  runAutomation,
  TRIGGER_VI,
  TRIGGER_HINT,
  KIND_VI,
} from '../lib/careAutomation';
import type { CareRule, CareTrigger, CareRuleKind, CreateRuleInput } from '../lib/careAutomation';
import { listSegments } from '../lib/marketing';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Button, Field, Alert, Badge, Skeleton, Input } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { DialogShell } from '../components/DialogShell';

const selectCls = 'h-10 w-full rounded border border-rule-strong bg-surface px-3 text-sm text-ink';
const textareaCls = 'w-full rounded border border-rule-strong bg-surface px-3 py-2 text-sm text-ink';

const PRESETS: CreateRuleInput[] = [
  { name: 'Chúc mừng sinh nhật', trigger: 'birthday', cooldownDays: 330, kind: 'marketing', message: 'Chúc mừng sinh nhật! Phòng khám tặng bạn ưu đãi đặc biệt trong tháng này.' },
  { name: 'Nhắc tái khám 90 ngày', trigger: 'recall', offsetDays: 90, cooldownDays: 90, kind: 'treatment_next', message: 'Đã đến lúc tái khám định kỳ. Liên hệ phòng khám để đặt lịch nhé!' },
  { name: 'Win-back khách ngủ đông 180 ngày', trigger: 'dormant', offsetDays: 180, cooldownDays: 180, kind: 'marketing', message: 'Lâu rồi không gặp! Phòng khám có ưu đãi chào đón bạn quay lại.' },
  { name: 'Chăm sóc hậu điều trị 7 ngày', trigger: 'post_treatment', offsetDays: 7, cooldownDays: 30, kind: 'treatment_next', message: 'Phòng khám hỏi thăm kết quả sau điều trị của bạn. Có gì cần hỗ trợ xin liên hệ ngay nhé!' },
];

function triggerTone(t: CareTrigger): 'accent' | 'ok' | 'warn' | 'neutral' {
  return t === 'birthday' ? 'accent' : t === 'recall' ? 'ok' : t === 'dormant' ? 'warn' : 'neutral';
}

export function CareAutomationPage() {
  const can = useAuthStore((s) => s.can);
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: ['care-rules'], queryFn: listRules });
  const [showCreate, setShowCreate] = useState(false);
  const [edit, setEdit] = useState<CareRule | null>(null);

  const invalidate = () => void qc.invalidateQueries({ queryKey: ['care-rules'] });

  const runAll = useMutation({
    mutationFn: () => runAutomation(),
    onSuccess: (r) => {
      const sent = r.reduce((a, x) => a + x.sent, 0);
      toast.success(`Đã chạy ${r.length} luật · gửi ${sent} tin`);
      invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const quickAdd = useMutation({
    mutationFn: (input: CreateRuleInput) => createRule(input),
    onSuccess: () => {
      toast.success('Đã thêm luật mẫu');
      invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        title="Chăm sóc tự động"
        meta="Luật CSKH chạy định kỳ: sinh nhật · tái khám · ngủ đông · hậu điều trị — gửi qua Zalo/SMS/Email, chỉ cho người đã đồng ý"
        action={
          can('marketing:manage') ? (
            <div className="flex gap-2">
              <Button variant="ghost" loading={runAll.isPending} onClick={() => runAll.mutate()}>
                Chạy tất cả ngay
              </Button>
              <Button onClick={() => setShowCreate(true)}>+ Tạo luật</Button>
            </div>
          ) : undefined
        }
      />

      <Alert tone="ok">
        Mỗi luật chạy 1 lần/ngày theo lịch nền. Khách đã nhận 1 luật sẽ không bị gửi lại trong khoảng “cooldown”. Bấm
        “Chạy tất cả ngay” để kích hoạt thủ công.
      </Alert>

      {rules.isLoading && <Skeleton className="h-40" />}
      {rules.isError && <Alert>{getErrorMessage(rules.error)}</Alert>}

      {rules.data?.length === 0 && (
        <div className="plate space-y-3 p-6">
          <div className="text-sm text-ink-soft">Chưa có luật nào. Thêm nhanh các luật mẫu thường dùng:</div>
          {can('marketing:manage') && (
            <div className="grid gap-2 sm:grid-cols-2">
              {PRESETS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => quickAdd.mutate(p)}
                  className="rounded-lg border border-rule px-3 py-2 text-left text-sm hover:bg-surface-sunk"
                >
                  <div className="font-medium">{p.name}</div>
                  <div className="text-xs text-ink-soft">{TRIGGER_VI[p.trigger]}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="space-y-3">
        {rules.data?.map((r) => (
          <RuleCard key={r.id} rule={r} onChange={invalidate} onEdit={() => setEdit(r)} />
        ))}
      </div>

      {showCreate && <RuleDialog onClose={() => setShowCreate(false)} onSaved={invalidate} />}
      {edit && <RuleDialog rule={edit} onClose={() => setEdit(null)} onSaved={invalidate} />}
    </div>
  );
}

function RuleCard({ rule, onChange, onEdit }: { rule: CareRule; onChange: () => void; onEdit: () => void }) {
  const can = useAuthStore((s) => s.can);
  const manage = can('marketing:manage');
  const [showActivity, setShowActivity] = useState(false);

  const toggle = useMutation({
    mutationFn: () => updateRule(rule.id, { enabled: !rule.enabled }),
    onSuccess: () => onChange(),
    onError: (err) => toast.error(getErrorMessage(err)),
  });
  const run = useMutation({
    mutationFn: () => runAutomation(rule.id),
    onSuccess: (r) => {
      const x = r[0];
      toast.success(x ? `Khớp ${x.matched} · gửi ${x.sent} · bỏ qua ${x.skippedCooldown + x.skippedConsent}` : 'Đã chạy');
      onChange();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
  const del = useMutation({
    mutationFn: () => deleteRule(rule.id),
    onSuccess: () => {
      toast.success('Đã xoá luật');
      onChange();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
  const activity = useQuery({ queryKey: ['care-activity', rule.id], queryFn: () => ruleActivity(rule.id), enabled: showActivity });

  const offsetLabel = rule.trigger === 'birthday' ? null : `≥ ${rule.offsetDays} ngày`;

  return (
    <div className={`plate p-4 ${rule.enabled ? '' : 'opacity-60'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold tracking-tight">{rule.name}</span>
            <Badge tone={triggerTone(rule.trigger)}>{TRIGGER_VI[rule.trigger]}</Badge>
            {!rule.enabled && <Badge tone="neutral">Tắt</Badge>}
          </div>
          <div className="mt-0.5 truncate text-xs text-ink-soft">{rule.message}</div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-soft">
            <span className="tabular">{rule.code}</span>
            {offsetLabel && <span>{offsetLabel}</span>}
            <span>Cooldown {rule.cooldownDays} ngày</span>
            <span>{KIND_VI[rule.kind]}</span>
            {rule.requireConsent && <span>Cần đồng ý</span>}
            <span className="tabular">Đã gửi 30 ngày: {rule.sent30d ?? 0}</span>
            {rule.lastRunAt && <span>Chạy gần nhất: {new Date(rule.lastRunAt).toLocaleString('vi-VN')}</span>}
          </div>
        </div>
        {manage && (
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" loading={run.isPending} onClick={() => run.mutate()}>
              Chạy ngay
            </Button>
            <button
              type="button"
              onClick={() => toggle.mutate()}
              className="rounded border border-rule-strong px-2 py-1 text-xs text-ink-soft hover:bg-surface-sunk"
            >
              {rule.enabled ? 'Tắt' : 'Bật'}
            </button>
            <button type="button" onClick={onEdit} className="text-xs text-accent hover:underline">
              Sửa
            </button>
            <button
              type="button"
              onClick={() => window.confirm(`Xoá luật "${rule.name}"?`) && del.mutate()}
              className="text-xs text-danger hover:underline"
            >
              Xoá
            </button>
          </div>
        )}
      </div>

      <button type="button" onClick={() => setShowActivity((v) => !v)} className="mt-2 text-xs text-accent hover:underline">
        {showActivity ? 'Ẩn hoạt động' : 'Hoạt động gần đây'}
      </button>
      {showActivity && (
        <div className="mt-2 rounded-lg border border-rule bg-surface-sunk p-3 text-xs">
          {activity.isLoading && <Skeleton className="h-10" />}
          {activity.data?.length === 0 && <div className="text-ink-soft">Chưa gửi lần nào.</div>}
          <ul className="space-y-1">
            {activity.data?.map((a, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span className="tabular">{a.mrn}</span>
                <span className={a.status === 'sent' ? 'text-ok' : 'text-danger'}>{a.status === 'sent' ? 'Đã gửi' : 'Lỗi'}</span>
                <span className="tabular text-ink-soft">{new Date(a.sentAt).toLocaleString('vi-VN')}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function RuleDialog({ rule, onClose, onSaved }: { rule?: CareRule; onClose: () => void; onSaved: () => void }) {
  const editing = !!rule;
  const segments = useQuery({ queryKey: ['segments'], queryFn: listSegments });
  const [name, setName] = useState(rule?.name ?? '');
  const [trigger, setTrigger] = useState<CareTrigger>(rule?.trigger ?? 'recall');
  const [offsetDays, setOffsetDays] = useState(String(rule?.offsetDays ?? 90));
  const [cooldownDays, setCooldownDays] = useState(String(rule?.cooldownDays ?? 90));
  const [kind, setKind] = useState<CareRuleKind>(rule?.kind ?? 'marketing');
  const [message, setMessage] = useState(rule?.message ?? '');
  const [segmentId, setSegmentId] = useState(rule?.segmentId ?? '');
  const [requireConsent, setRequireConsent] = useState(rule?.requireConsent ?? true);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => {
      const base = {
        name: name.trim(),
        offsetDays: Number(offsetDays) || 0,
        cooldownDays: Number(cooldownDays) || 1,
        kind,
        message: message.trim(),
        segmentId: segmentId || null,
        requireConsent,
      };
      return editing ? updateRule(rule!.id, base) : createRule({ ...base, trigger });
    },
    onSuccess: () => {
      toast.success(editing ? 'Đã cập nhật luật' : 'Đã tạo luật');
      onSaved();
      onClose();
    },
    onError: (err) => setError(getErrorMessage(err)),
  });

  return (
    <DialogShell eyebrow={editing ? 'Sửa luật' : 'Luật mới'} title="Luật chăm sóc tự động" onClose={onClose} maxWidth="max-w-2xl">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          save.mutate();
        }}
        className="space-y-4 p-5"
      >
        {error && <Alert>{error}</Alert>}
        <Field label="Tên luật *">
          <Input value={name} onChange={(e) => setName(e.target.value)} required placeholder="VD: Nhắc tái khám 90 ngày" />
        </Field>

        <Field label="Loại kích hoạt *" hint={TRIGGER_HINT[trigger]}>
          <select
            value={trigger}
            onChange={(e) => setTrigger(e.target.value as CareTrigger)}
            disabled={editing}
            className={selectCls}
          >
            {(Object.keys(TRIGGER_VI) as CareTrigger[]).map((t) => (
              <option key={t} value={t}>
                {TRIGGER_VI[t]}
              </option>
            ))}
          </select>
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          {trigger !== 'birthday' && (
            <Field label="Số ngày (offset)" hint="Ngưỡng tính từ mốc sự kiện">
              <Input inputMode="numeric" value={offsetDays} onChange={(e) => setOffsetDays(e.target.value.replace(/[^\d]/g, ''))} className="tabular" />
            </Field>
          )}
          <Field label="Cooldown (ngày)" hint="Không gửi lại trong khoảng này">
            <Input inputMode="numeric" value={cooldownDays} onChange={(e) => setCooldownDays(e.target.value.replace(/[^\d]/g, ''))} className="tabular" />
          </Field>
          <Field label="Nhóm template">
            <select value={kind} onChange={(e) => setKind(e.target.value as CareRuleKind)} className={selectCls}>
              {(Object.keys(KIND_VI) as CareRuleKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_VI[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Giới hạn nhóm khách (tuỳ chọn)">
            <select value={segmentId} onChange={(e) => setSegmentId(e.target.value)} className={selectCls}>
              <option value="">Tất cả khách khớp</option>
              {segments.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field label="Nội dung *" hint="Văn bản chung — KHÔNG chứa thông tin bệnh nhân. Lời chào {{ten}} tự thêm.">
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} required className={textareaCls} />
        </Field>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={requireConsent} onChange={(e) => setRequireConsent(e.target.checked)} />
          Chỉ gửi cho người đã đồng ý nhận marketing
        </label>

        <div className="flex justify-end gap-2 border-t border-rule pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" loading={save.isPending} disabled={!name.trim() || !message.trim()}>
            {editing ? 'Lưu' : 'Tạo luật'}
          </Button>
        </div>
      </form>
    </DialogShell>
  );
}
