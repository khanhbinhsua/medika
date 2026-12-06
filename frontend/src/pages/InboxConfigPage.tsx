import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { fetchInboxSettings, saveInboxSettings, testFbSend } from '../lib/inbox';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Badge, Button, Field, Input, Skeleton } from '../components/ui';
import { PageHeader } from '../components/PageHeader';

export function InboxConfigPage() {
  const canManage = useAuthStore((s) => s.can)('inbox:manage');
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['inbox-settings'], queryFn: fetchInboxSettings });

  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [pageToken, setPageToken] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [fbSecret, setFbSecret] = useState('');
  const [callSecret, setCallSecret] = useState('');
  const [testUser, setTestUser] = useState('');
  const [testText, setTestText] = useState('Tin nhắn thử từ CRM');

  const s = settings.data;
  const endpointVal = endpoint ?? s?.fbSendEndpoint ?? '';

  const save = useMutation({
    mutationFn: (fbEnabled: boolean) =>
      saveInboxSettings({
        fbEnabled,
        fbSendEndpoint: endpointVal.trim() || null,
        ...(pageToken.trim() ? { fbPageToken: pageToken.trim() } : {}),
        ...(verifyToken.trim() ? { fbVerifyToken: verifyToken.trim() } : {}),
        ...(fbSecret.trim() ? { fbWebhookSecret: fbSecret.trim() } : {}),
        ...(callSecret.trim() ? { callWebhookSecret: callSecret.trim() } : {}),
      }),
    onSuccess: (data) => {
      toast.success(data.fbEnabled ? 'Đã lưu & bật Facebook' : 'Đã lưu cấu hình');
      setPageToken(''); setVerifyToken(''); setFbSecret(''); setCallSecret(''); setEndpoint(null);
      void qc.invalidateQueries({ queryKey: ['inbox-settings'] });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const test = useMutation({
    mutationFn: () => testFbSend(testUser.trim(), testText.trim()),
    onSuccess: (r) => {
      if (r.ok) toast.success('Đã gửi tin thử — kiểm tra Messenger của người nhận');
      else toast.error(`Gửi thất bại: ${r.error ?? 'không rõ'}`);
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (!canManage) return <Alert>Bạn không có quyền cấu hình kênh (inbox:manage).</Alert>;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title="Cấu hình kênh hộp thư" meta="Facebook Messenger & Tổng đài cho Hộp thư đa kênh — cấu hình ngay trong app" />

      {settings.isError && <Alert>{getErrorMessage(settings.error)}</Alert>}
      {settings.isPending || !s ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          {/* Facebook */}
          <div className="plate flex items-center justify-between p-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="field-label">Facebook Messenger</span>
                <Badge tone={s.fbEnabled ? 'ok' : 'neutral'}>{s.fbEnabled ? 'Đang bật' : 'Đang tắt'}</Badge>
              </div>
              <p className="mt-1 text-xs text-ink-soft">
                {s.hasFbPageToken ? 'Đã có Page token' : 'Chưa có Page token'}
                {s.hasFbVerifyToken ? ' · có verify token' : ''}{s.hasFbWebhookSecret ? ' · có webhook secret' : ''}
              </p>
            </div>
            {s.fbEnabled ? (
              <Button variant="ghost" loading={save.isPending} onClick={() => save.mutate(false)}>Tắt</Button>
            ) : (
              <Button loading={save.isPending} onClick={() => save.mutate(true)} disabled={!s.hasFbPageToken && !pageToken.trim()}>Bật</Button>
            )}
          </div>

          <section className="plate space-y-4 p-4">
            <div className="field-label">Cấu hình Facebook Page</div>
            <Field label="Page access token" hint={s.hasFbPageToken ? 'Để trống nếu giữ token hiện tại' : 'Từ Facebook Developers / Meta Business'}>
              <Input value={pageToken} onChange={(e) => setPageToken(e.target.value)} placeholder="••••••" autoComplete="off" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Verify token (webhook)" hint="Trùng giá trị khai ở Meta webhook">
                <Input value={verifyToken} onChange={(e) => setVerifyToken(e.target.value)} placeholder={s.hasFbVerifyToken ? '••••••' : 'chuỗi tự đặt'} autoComplete="off" />
              </Field>
              <Field label="Webhook secret (tuỳ chọn)">
                <Input value={fbSecret} onChange={(e) => setFbSecret(e.target.value)} placeholder={s.hasFbWebhookSecret ? '••••••' : 'header x-fb-secret'} autoComplete="off" />
              </Field>
            </div>
            <Field label="Send endpoint" hint="Để trống dùng mặc định Graph API">
              <Input value={endpointVal} onChange={(e) => setEndpoint(e.target.value)} placeholder="https://graph.facebook.com/v21.0/me/messages" />
            </Field>
            <p className="text-xs text-ink-faint">Page token lưu mã hoá, không hiển thị lại. Webhook Facebook trỏ về <span className="tabular">/api/inbox/webhook/facebook</span>.</p>
            <div className="flex justify-end">
              <Button loading={save.isPending} onClick={() => save.mutate(s.fbEnabled)}>Lưu cấu hình</Button>
            </div>
          </section>

          {/* Tổng đài */}
          <section className="plate space-y-3 p-4">
            <div className="field-label">Tổng đài (webhook cuộc gọi)</div>
            <p className="text-xs text-ink-soft">Secret bảo vệ webhook tổng đài <span className="tabular">/api/inbox/webhook/call</span> (gửi qua header x-call-secret).</p>
            <Field label="Call webhook secret (tuỳ chọn)">
              <Input value={callSecret} onChange={(e) => setCallSecret(e.target.value)} placeholder={s.hasCallWebhookSecret ? '••••••' : 'secret tổng đài'} autoComplete="off" />
            </Field>
            <div className="flex justify-end">
              <Button loading={save.isPending} onClick={() => save.mutate(s.fbEnabled)}>Lưu secret tổng đài</Button>
            </div>
          </section>

          {/* Gửi thử FB */}
          <section className="plate space-y-3 p-4">
            <div className="field-label">Gửi thử Facebook</div>
            <p className="text-xs text-ink-soft">Gửi một tin thử tới một PSID để kiểm tra Page token (cần bật Facebook).</p>
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <Field label="PSID"><Input value={testUser} onChange={(e) => setTestUser(e.target.value)} placeholder="người nhận" /></Field>
              <Field label="Nội dung"><Input value={testText} onChange={(e) => setTestText(e.target.value)} /></Field>
              <Button className="h-10" loading={test.isPending} disabled={!s.fbEnabled || !testUser.trim() || !testText.trim()} onClick={() => test.mutate()}>Gửi thử</Button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
