import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { fetchZaloSettings, saveZaloSettings, testZaloSend } from '../lib/zalo';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Badge, Button, Field, Input, Skeleton } from '../components/ui';
import { PageHeader } from '../components/PageHeader';

export function ZaloGatewayPage() {
  const canManage = useAuthStore((s) => s.can)('zalo:manage');
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['zalo-settings'], queryFn: fetchZaloSettings });

  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [testUser, setTestUser] = useState('');
  const [testText, setTestText] = useState('Tin nhắn thử từ CRM');

  const s = settings.data;
  const endpointVal = endpoint ?? s?.sendEndpoint ?? '';

  const save = useMutation({
    mutationFn: (enabled: boolean) =>
      saveZaloSettings({
        enabled,
        sendEndpoint: endpointVal.trim() || null,
        ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
        ...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {}),
      }),
    onSuccess: (data) => {
      toast.success(data.enabled ? 'Đã lưu & bật Zalo OA' : 'Đã lưu cấu hình Zalo OA');
      setAccessToken(''); setWebhookSecret(''); setEndpoint(null);
      void qc.invalidateQueries({ queryKey: ['zalo-settings'] });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const test = useMutation({
    mutationFn: () => testZaloSend(testUser.trim(), testText.trim()),
    onSuccess: (r) => {
      if (r.ok) toast.success('Đã gửi tin thử — kiểm tra Zalo của người nhận');
      else toast.error(`Gửi thất bại: ${r.error ?? 'không rõ'}`);
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (!canManage) return <Alert>Bạn không có quyền cấu hình Zalo OA (zalo:manage).</Alert>;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title="Cấu hình Zalo OA" meta="Kết nối Official Account để chat 2 chiều với khách trong Hộp thư Zalo" />

      {settings.isError && <Alert>{getErrorMessage(settings.error)}</Alert>}
      {settings.isPending || !s ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <div className="plate flex items-center justify-between p-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="field-label">Trạng thái</span>
                <Badge tone={s.enabled ? 'ok' : 'neutral'}>{s.enabled ? 'Đang bật' : 'Đang tắt'}</Badge>
              </div>
              <p className="mt-1 text-xs text-ink-soft">
                {s.hasAccessToken ? 'Đã có Access token' : 'Chưa cấu hình Access token'}
                {s.hasWebhookSecret ? ' · có webhook secret' : ''}
              </p>
            </div>
            {s.enabled ? (
              <Button variant="ghost" loading={save.isPending} onClick={() => save.mutate(false)}>Tắt</Button>
            ) : (
              <Button loading={save.isPending} onClick={() => save.mutate(true)} disabled={!s.hasAccessToken && !accessToken.trim()}>Bật</Button>
            )}
          </div>

          <section className="plate space-y-4 p-4">
            <div className="field-label">Cấu hình Official Account</div>
            <Field label="Access token (OA)" hint={s.hasAccessToken ? 'Để trống nếu giữ token hiện tại' : 'Lấy từ Zalo OA Open Platform'}>
              <Input value={accessToken} onChange={(e) => setAccessToken(e.target.value)} placeholder="••••••" autoComplete="off" />
            </Field>
            <Field label="Send endpoint" hint="Để trống dùng mặc định Zalo OA v3.0">
              <Input value={endpointVal} onChange={(e) => setEndpoint(e.target.value)} placeholder="https://openapi.zalo.me/v3.0/oa/message/cs" />
            </Field>
            <Field label="Webhook secret" hint={s.hasWebhookSecret ? 'Để trống nếu giữ secret hiện tại' : 'Bảo vệ webhook /api/zalo/webhook (tuỳ chọn)'}>
              <Input value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value)} placeholder="••••••" autoComplete="off" />
            </Field>
            <p className="text-xs text-ink-faint">Access token được lưu mã hoá, không hiển thị lại. Khi bật, Hộp thư Zalo sẽ gửi qua cấu hình này.</p>
            <div className="flex justify-end">
              <Button loading={save.isPending} onClick={() => save.mutate(s.enabled)}>Lưu cấu hình</Button>
            </div>
          </section>

          <section className="plate space-y-3 p-4">
            <div className="field-label">Gửi thử</div>
            <p className="text-xs text-ink-soft">Gửi một tin thử tới một OA user id để kiểm tra cấu hình (cần bật & khách đã nhắn OA trong 48h).</p>
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <Field label="OA user id"><Input value={testUser} onChange={(e) => setTestUser(e.target.value)} placeholder="user_id" /></Field>
              <Field label="Nội dung"><Input value={testText} onChange={(e) => setTestText(e.target.value)} /></Field>
              <Button className="h-10" loading={test.isPending} disabled={!s.enabled || !testUser.trim() || !testText.trim()} onClick={() => test.mutate()}>Gửi thử</Button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
