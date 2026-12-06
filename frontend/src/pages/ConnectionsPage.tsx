import { useState } from 'react';
import { useAuthStore } from '../stores/auth.store';
import { Alert, cx } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { SmsGatewayPage } from './SmsGatewayPage';
import { ZaloGatewayPage } from './ZaloGatewayPage';
import { InboxConfigPage } from './InboxConfigPage';
import { IntegrationsPage } from './IntegrationsPage';

/**
 * Khu "Kết nối & tích hợp" — gom các trang cấu hình kênh ngoài vào một nơi, hiện theo tab.
 * Mỗi tab tái dùng nguyên trang cấu hình sẵn có (mỗi trang tự nạp dữ liệu + tiêu đề riêng).
 */
export function ConnectionsPage() {
  const can = useAuthStore((s) => s.can);
  const tabs = [
    { key: 'sms', label: 'Cổng SMS', perm: 'notification:manage', render: () => <SmsGatewayPage /> },
    { key: 'zalo', label: 'Zalo OA', perm: 'zalo:manage', render: () => <ZaloGatewayPage /> },
    { key: 'inbox', label: 'Facebook & Tổng đài', perm: 'inbox:manage', render: () => <InboxConfigPage /> },
    { key: 'integration', label: 'HIS/LIS/PACS/ERP', perm: 'integration:read', render: () => <IntegrationsPage /> },
  ].filter((t) => can(t.perm));

  const [active, setActive] = useState(tabs[0]?.key ?? '');

  if (tabs.length === 0) {
    return <div className="mx-auto max-w-2xl"><Alert>Bạn không có quyền cấu hình kết nối nào.</Alert></div>;
  }
  const current = tabs.find((t) => t.key === active) ?? tabs[0]!;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title="Kết nối & tích hợp" meta="Cấu hình các kênh ngoài: SMS, Zalo OA, Facebook, tổng đài, HIS/LIS/PACS/ERP" />
      <div className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActive(t.key)}
            className={cx(
              'rounded-md border px-3 py-1.5 text-sm',
              current.key === t.key ? 'border-accent text-accent' : 'border-rule-strong text-ink-soft hover:bg-surface-sunk',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {current.render()}
    </div>
  );
}
