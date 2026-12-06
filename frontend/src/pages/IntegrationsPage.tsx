import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  fetchIntegrations, saveIntegration, testIntegration, fetchSyncLog,
  SYSTEM_VI, DIRECTION_VI, SYNC_STATUS_TONE, type IntegrationSettings,
} from '../lib/integrations';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Badge, Button, Field, Input, Skeleton, cx } from '../components/ui';
import { PageHeader } from '../components/PageHeader';

export function IntegrationsPage() {
  const canManage = useAuthStore((s) => s.can)('integration:manage');
  const [logSystem, setLogSystem] = useState('');
  const settings = useQuery({ queryKey: ['integrations'], queryFn: fetchIntegrations });
  const log = useQuery({ queryKey: ['integration-sync-log', logSystem], queryFn: () => fetchSyncLog(logSystem || undefined) });

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        title="Tích hợp hệ thống ngoài"
        meta="HIS · LIS · PACS · ERP — khung opt-in, mặc định TẮT. Bật & cấu hình khi nối hệ thống thật."
      />

      <Alert tone="warn">
        Đây là <b>khung tích hợp</b>: lưu cấu hình + nhật ký + chạy thử (mock). Connector thật theo từng chuẩn
        (HL7/FHIR/DICOM…) sẽ được nối sau mà không đổi khung. Khoá API được mã hoá trước khi lưu.
      </Alert>

      {settings.isError ? (
        <Alert>{getErrorMessage(settings.error)}</Alert>
      ) : settings.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {settings.data!.map((s) => (
            <SystemCard key={s.system} s={s} canManage={canManage} onSaved={() => { void settings.refetch(); void log.refetch(); }} />
          ))}
        </div>
      )}

      {/* Nhật ký đồng bộ */}
      <section className="plate overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-rule bg-surface-sunk px-4 py-2">
          <h2 className="field-label">Nhật ký đồng bộ</h2>
          <select value={logSystem} onChange={(e) => setLogSystem(e.target.value)} className="h-7 rounded border border-rule-strong bg-surface px-2 text-xs text-ink">
            <option value="">Tất cả hệ thống</option>
            {Object.entries(SYSTEM_VI).map(([k, v]) => <option key={k} value={k}>{v.split(' —')[0]}</option>)}
          </select>
        </div>
        {log.isPending ? (
          <div className="p-4"><Skeleton className="h-24" /></div>
        ) : log.data && log.data.length > 0 ? (
          <div className="divide-y divide-rule text-sm">
            {log.data.map((e) => (
              <div key={e.id} className="flex items-center justify-between gap-2 px-4 py-2">
                <div className="min-w-0">
                  <span className="font-medium uppercase">{e.system}</span>
                  <span className="ml-2 text-xs text-ink-soft">{DIRECTION_VI[e.direction] ?? e.direction} · {e.eventType}</span>
                  {e.message && <div className="truncate text-xs text-ink-faint" title={e.message}>{e.message}</div>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge tone={SYNC_STATUS_TONE[e.status] ?? 'neutral'}>{e.status}</Badge>
                  <span className="tabular text-[11px] text-ink-faint">{new Date(e.createdAt).toLocaleString('vi-VN')}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-ink-soft">Chưa có nhật ký đồng bộ.</p>
        )}
      </section>
    </div>
  );
}

function SystemCard({ s, canManage, onSaved }: { s: IntegrationSettings; canManage: boolean; onSaved: () => void }) {
  const qc = useQueryClient();
  const [enabled, setEnabled] = useState(s.enabled);
  const [baseUrl, setBaseUrl] = useState(s.baseUrl ?? '');
  const [apiKey, setApiKey] = useState('');
  const [note, setNote] = useState(s.note ?? '');

  const save = useMutation({
    mutationFn: () => saveIntegration(s.system, {
      enabled,
      baseUrl: baseUrl.trim() || null,
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      note: note.trim() || null,
    }),
    onSuccess: (rows) => { qc.setQueryData(['integrations'], rows); setApiKey(''); toast.success('Đã lưu cấu hình'); onSaved(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const test = useMutation({
    mutationFn: () => testIntegration(s.system),
    onSuccess: (r) => { r.ok ? toast.success(r.message) : toast.error(r.message); onSaved(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <div className="plate space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold text-ink">{(SYSTEM_VI[s.system] ?? s.system).split(' —')[0]}</div>
          <div className="text-xs text-ink-faint">{(SYSTEM_VI[s.system] ?? '').split('— ')[1] ?? ''}</div>
        </div>
        <Badge tone={s.enabled ? 'ok' : 'neutral'}>{s.enabled ? 'Đang bật' : 'Đang tắt'}</Badge>
      </div>

      {canManage ? (
        <>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-4 w-4 accent-[rgb(var(--accent))]" />
            Bật tích hợp
          </label>
          <Field label="Endpoint (URL)"><Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://his.example.com/api" className="h-9 text-sm" /></Field>
          <Field label={s.hasKey ? 'API key (đã lưu — nhập để thay)' : 'API key'}>
            <Input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={s.hasKey ? '••••••••' : 'Khoá truy cập'} className="h-9 text-sm" />
          </Field>
          <Field label="Ghi chú"><Input value={note} onChange={(e) => setNote(e.target.value)} className="h-9 text-sm" /></Field>
          <div className="flex gap-2">
            <Button className="h-8 flex-1 px-3 text-xs" loading={save.isPending} onClick={() => save.mutate()}>Lưu</Button>
            <Button variant="ghost" className="h-8 px-3 text-xs" loading={test.isPending} onClick={() => test.mutate()}>Thử kết nối</Button>
          </div>
        </>
      ) : (
        <dl className="space-y-1 text-sm text-ink-soft">
          <div className="flex justify-between"><dt>Endpoint</dt><dd className={cx('tabular truncate', !s.baseUrl && 'text-ink-faint')}>{s.baseUrl ?? '—'}</dd></div>
          <div className="flex justify-between"><dt>API key</dt><dd>{s.hasKey ? 'đã cấu hình' : '—'}</dd></div>
          {s.note && <div className="text-xs text-ink-faint">{s.note}</div>}
        </dl>
      )}
    </div>
  );
}
