import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { fetchSmsSettings, saveSmsSettings, testSmsSend } from '../lib/sms';
import { getErrorMessage } from '../lib/api-client';
import { Alert, Badge, Button, Field, Input, Skeleton } from '../components/ui';
import { PageHeader } from '../components/PageHeader';

export function SmsGatewayPage() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['sms-settings'], queryFn: fetchSmsSettings });

  const [brandname, setBrandname] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [testPhone, setTestPhone] = useState('');

  const s = settings.data;
  const brandVal = brandname ?? s?.brandname ?? '';

  const save = useMutation({
    mutationFn: (enabled: boolean) =>
      saveSmsSettings({
        enabled,
        brandname: brandVal.trim(),
        ...(apiKey.trim() && secretKey.trim() ? { apiKey: apiKey.trim(), secretKey: secretKey.trim() } : {}),
      }),
    onSuccess: (data) => {
      toast.success(data.enabled ? 'Đã lưu & bật cổng SMS' : 'Đã lưu cấu hình SMS');
      setApiKey(''); setSecretKey(''); setBrandname(null);
      void qc.invalidateQueries({ queryKey: ['sms-settings'] });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const test = useMutation({
    mutationFn: () => testSmsSend(testPhone.trim()),
    onSuccess: (r) => {
      if (r.ok) toast.success('Đã gửi tin thử — kiểm tra điện thoại');
      else toast.error(`Gửi thất bại: ${r.error ?? 'không rõ'}`);
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title="Cổng SMS Brandname" meta="Gửi SMS gắn tên thương hiệu (eSMS.vn) cho nhắc lịch, xác nhận, telesale" />

      {settings.isError && <Alert>{getErrorMessage(settings.error)}</Alert>}
      {settings.isPending || !s ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <div className="plate flex items-center justify-between p-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="field-label">Trạng thái cổng</span>
                <Badge tone={s.enabled ? 'ok' : 'neutral'}>{s.enabled ? 'Đang bật' : 'Đang tắt'}</Badge>
              </div>
              <p className="mt-1 text-xs text-ink-soft">
                {s.hasCredentials ? 'Đã có ApiKey/SecretKey' : 'Chưa cấu hình ApiKey/SecretKey'}
                {s.brandname ? ` · Brandname: ${s.brandname}` : ''}
              </p>
            </div>
            {s.enabled ? (
              <Button variant="ghost" loading={save.isPending} onClick={() => save.mutate(false)}>Tắt cổng</Button>
            ) : (
              <Button loading={save.isPending} onClick={() => save.mutate(true)} disabled={!s.hasCredentials && !(apiKey.trim() && secretKey.trim())}>
                Bật cổng
              </Button>
            )}
          </div>

          <section className="plate space-y-4 p-4">
            <div className="field-label">Cấu hình eSMS.vn</div>
            <Field label="Brandname (tên thương hiệu đã đăng ký)">
              <Input value={brandVal} onChange={(e) => setBrandname(e.target.value)} placeholder="vd MEDIKA" maxLength={60} />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="ApiKey" hint={s.hasCredentials ? 'Để trống nếu giữ khoá hiện tại' : undefined}>
                <Input value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="••••••" autoComplete="off" />
              </Field>
              <Field label="SecretKey" hint={s.hasCredentials ? 'Để trống nếu giữ khoá hiện tại' : undefined}>
                <Input value={secretKey} onChange={(e) => setSecretKey(e.target.value)} placeholder="••••••" autoComplete="off" />
              </Field>
            </div>
            <p className="text-xs text-ink-faint">Khoá được lưu mã hoá, không hiển thị lại. Nhập cả ApiKey và SecretKey để cập nhật khoá.</p>
            <div className="flex justify-end">
              <Button loading={save.isPending} onClick={() => save.mutate(s.enabled)} disabled={!brandVal.trim()}>Lưu cấu hình</Button>
            </div>
          </section>

          <section className="plate space-y-3 p-4">
            <div className="field-label">Gửi thử</div>
            <p className="text-xs text-ink-soft">Gửi một tin thử tới số điện thoại để kiểm tra cấu hình (cần bật cổng).</p>
            <div className="flex items-end gap-2">
              <Field label="Số điện thoại"><Input value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="09xxxxxxxx" /></Field>
              <Button className="h-10" loading={test.isPending} disabled={!s.enabled || !testPhone.trim()} onClick={() => test.mutate()}>Gửi thử</Button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
