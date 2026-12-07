import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { fetchPatients } from '../lib/patients';
import {
  fetchOverview,
  fetchAppointmentsTimeline,
  fetchAppointmentsByStatus,
  fetchFinanceSummary,
  fetchMarketingSource,
  APPOINTMENT_STATUS_VI,
} from '../lib/reports';
import { useAuthStore, ROLE_LABELS } from '../stores/auth.store';
import { PageHeader } from '../components/PageHeader';
import { Badge, Skeleton, cx } from '../components/ui';
import { Donut, TrendLine, chartColor } from '../components/charts';

// ── Định dạng số ───────────────────────────────────────────────────────
const nf = new Intl.NumberFormat('vi-VN');

/** Tiền VND gọn: 12,5 tr · 3,2 tỷ — để KPI không tràn ô. */
function compactVnd(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(n % 1_000_000_000 ? 1 : 0).replace('.', ',')} tỷ`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0).replace('.', ',')} tr`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return nf.format(n);
}

const METHOD_VI: Record<string, string> = {
  cash: 'Tiền mặt',
  card: 'Thẻ',
  transfer: 'Chuyển khoản',
  prepaid: 'Thẻ trả trước',
  ewallet: 'Ví điện tử',
  points: 'Điểm',
};

const SOURCE_VI: Record<string, string> = {
  unknown: 'Chưa rõ',
  walkin: 'Vãng lai',
  referral: 'Giới thiệu',
  facebook: 'Facebook',
  zalo: 'Zalo',
  google: 'Google',
  tiktok: 'TikTok',
  website: 'Website',
};

export function DashboardPage() {
  const { user, can } = useAuthStore();
  const canReport = can('report:read');
  const canPatients = can('patient:read');

  const overview = useQuery({ queryKey: ['report', 'overview'], queryFn: fetchOverview, enabled: canReport });
  const timeline = useQuery({ queryKey: ['report', 'timeline'], queryFn: () => fetchAppointmentsTimeline(), enabled: canReport });
  const byStatus = useQuery({ queryKey: ['report', 'by-status'], queryFn: () => fetchAppointmentsByStatus(), enabled: canReport });
  const finance = useQuery({ queryKey: ['report', 'finance'], queryFn: () => fetchFinanceSummary(), enabled: canReport });
  const marketing = useQuery({ queryKey: ['report', 'marketing'], queryFn: () => fetchMarketingSource(), enabled: canReport });

  const patients = useQuery({
    queryKey: ['patients', 1, ''],
    queryFn: () => fetchPatients({ page: 1, pageSize: 6 }),
    enabled: canPatients,
  });

  const today = new Date().toLocaleDateString('vi-VN', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const ov = overview.data;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader
        eyebrow={ROLE_LABELS[user?.role ?? ''] ?? user?.role}
        title={`Chào ${user?.fullName ?? ''}`}
        meta={today}
        action={
          canReport ? (
            <Link
              to="/bao-cao"
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-rule-strong bg-surface px-3 text-xs font-medium text-ink-soft transition-colors duration-150 hover:bg-surface-sunk hover:text-ink"
            >
              Báo cáo chi tiết
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M4 8h8M8.5 4.5 12 8l-3.5 3.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
          ) : undefined
        }
      />

      {/* ── KPI ─────────────────────────────────────────────────────── */}
      {canReport ? (
        <>
          <div className="field-label flex items-center gap-2 text-ink-faint">
            <span>Chỉ số · 30 ngày gần nhất</span>
            <span className="h-px flex-1 bg-rule" aria-hidden="true" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Stat
              label="Bệnh nhân đang theo dõi"
              value={ov ? nf.format(ov.activePatients) : null}
              foot={ov ? <PosDelta n={ov.newPatientsLast30d} suffix="mới trong 30 ngày" /> : null}
              to={canPatients ? '/benh-nhan' : undefined}
              tone="accent"
            />
            <Stat
              label="Lịch hẹn sắp tới"
              value={ov ? nf.format(ov.appointmentsUpcoming) : null}
              foot={ov ? `${nf.format(ov.appointmentsCompletedLast30d)} đã hoàn thành (30 ngày)` : null}
              to={can('appointment:read') ? '/lich-hen' : undefined}
              tone="ok"
            />
            <Stat
              label="Doanh thu · 30 ngày"
              value={finance.data ? compactVnd(finance.data.revenueVnd) : null}
              foot={finance.data ? `Thực thu ${compactVnd(finance.data.cashInVnd)}` : null}
              tone="accent"
            />
            <Stat
              label="Đơn thuốc hiệu lực"
              value={ov ? nf.format(ov.activePrescriptions) : null}
              tone="warn"
            />
            <Stat
              label="Tài liệu lưu trữ"
              value={ov ? nf.format(ov.documentsTotal) : null}
            />
            <Stat
              label="Công nợ khách hàng"
              value={finance.data ? compactVnd(finance.data.customerReceivableVnd) : null}
              foot={finance.data ? `Phải trả NCC ${compactVnd(finance.data.supplierPayableVnd)}` : null}
              tone={finance.data && finance.data.customerReceivableVnd > 0 ? 'danger' : 'neutral'}
            />
          </div>

          {/* ── Biểu đồ ─────────────────────────────────────────────── */}
          <div className="grid gap-4 lg:grid-cols-5">
            <Panel title="Lịch hẹn theo ngày" className="lg:col-span-3">
              {timeline.isPending ? (
                <Skeleton className="h-40 w-full" />
              ) : timeline.data && timeline.data.length > 0 ? (
                <TrendLine
                  data={timeline.data.map((p) => ({
                    label: new Date(p.day).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }),
                    primary: p.total,
                    secondary: p.completed,
                  }))}
                  primaryLabel="Tổng lịch hẹn"
                  secondaryLabel="Hoàn thành"
                />
              ) : (
                <Empty>Chưa có lịch hẹn trong kỳ.</Empty>
              )}
            </Panel>

            <Panel title="Trạng thái lịch hẹn" className="lg:col-span-2">
              {byStatus.isPending ? (
                <Skeleton className="h-40 w-full" />
              ) : byStatus.data && byStatus.data.some((s) => s.count > 0) ? (
                <Donut
                  data={byStatus.data.map((s) => ({ label: APPOINTMENT_STATUS_VI[s.status] ?? s.status, value: s.count }))}
                  format={(n) => nf.format(n)}
                />
              ) : (
                <Empty>Chưa có dữ liệu trạng thái.</Empty>
              )}
            </Panel>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Doanh thu theo phương thức */}
            <Panel title="Doanh thu theo phương thức · 30 ngày">
              {finance.isPending ? (
                <Skeleton className="h-28 w-full" />
              ) : finance.data && finance.data.revenueByMethod.length > 0 ? (
                <MethodBars rows={finance.data.revenueByMethod} />
              ) : (
                <Empty>Chưa phát sinh doanh thu.</Empty>
              )}
            </Panel>

            {/* Nguồn khách */}
            <Panel title="Nguồn khách hàng mới · 30 ngày">
              {marketing.isPending ? (
                <Skeleton className="h-28 w-full" />
              ) : marketing.data && marketing.data.length > 0 ? (
                <ul className="space-y-2">
                  {[...marketing.data]
                    .sort((a, b) => b.newPatients - a.newPatients)
                    .slice(0, 6)
                    .map((row, i) => (
                      <li key={row.source} className="flex items-center justify-between gap-3 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: chartColor(i) }} />
                          <span className="truncate text-ink-soft">{SOURCE_VI[row.source] ?? row.source}</span>
                        </span>
                        <span className="flex shrink-0 items-baseline gap-3">
                          <span className="tabular font-medium text-ink">{nf.format(row.newPatients)} KH</span>
                          <span className="tabular w-20 text-right text-xs text-ink-faint">{compactVnd(row.revenueVnd)}</span>
                        </span>
                      </li>
                    ))}
                </ul>
              ) : (
                <Empty>Chưa có dữ liệu nguồn khách.</Empty>
              )}
            </Panel>
          </div>
        </>
      ) : (
        canPatients && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat
              label="Hồ sơ bệnh nhân"
              value={patients.data ? nf.format(patients.data.pagination.total) : null}
              to="/benh-nhan"
              tone="accent"
            />
          </div>
        )
      )}

      {/* ── Hồ sơ mới nhất ──────────────────────────────────────────── */}
      {canPatients && (
        <Panel
          title="Hồ sơ mới nhất"
          action={
            <Link to="/benh-nhan" className="text-xs text-accent hover:underline">
              Xem tất cả
            </Link>
          }
          flush
        >
          {patients.isPending ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-5 w-full" />
              ))}
            </div>
          ) : patients.data && patients.data.data.length > 0 ? (
            <ul>
              {patients.data.data.map((p) => (
                <li key={p.id} className="border-b border-rule last:border-0">
                  <Link
                    to={`/benh-nhan/${p.id}`}
                    className="flex items-center justify-between gap-4 px-4 py-2.5 transition-colors duration-150 hover:bg-surface-sunk"
                  >
                    <span className="min-w-0 truncate text-sm text-ink">
                      {p.firstName} {p.lastName}
                    </span>
                    <span className="tabular shrink-0 text-xs text-ink-faint">{p.mrn}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="p-6 text-center text-sm text-ink-soft">Chưa có hồ sơ nào.</p>
          )}
        </Panel>
      )}

      {/* ── Quyền tài khoản (thu gọn) ───────────────────────────────── */}
      <details className="plate bg-surface-sunk px-4 py-3 [&_summary]:cursor-pointer">
        <summary className="field-label select-none text-ink-soft">
          Quyền của tài khoản này ({(user?.permissions ?? []).length})
        </summary>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {(user?.permissions ?? []).map((p) => (
            <Badge key={p}>{p}</Badge>
          ))}
        </div>
      </details>
    </div>
  );
}

// ── Thành phần phụ ───────────────────────────────────────────────────

type Tone = 'accent' | 'ok' | 'warn' | 'danger' | 'neutral';
const TONE_BAR: Record<Tone, string> = {
  accent: 'bg-accent',
  ok: 'bg-ok',
  warn: 'bg-warn',
  danger: 'bg-danger',
  neutral: 'bg-rule-strong',
};

function Stat({
  label,
  value,
  foot,
  to,
  tone = 'neutral',
}: {
  label: string;
  value: ReactNode;
  foot?: ReactNode;
  to?: string;
  tone?: Tone;
}) {
  const body = (
    <div className="plate group relative h-full overflow-hidden p-4 transition-[border-color,box-shadow] duration-150 hover:border-rule-strong hover:shadow-[var(--shadow-2)]">
      <span aria-hidden="true" className={cx('absolute inset-x-0 top-0 h-[2px]', TONE_BAR[tone])} />
      <div className="field-label">{label}</div>
      <div className="tabular mt-2.5 text-[26px] font-semibold leading-none tracking-tight text-ink">
        {value === null || value === undefined ? <Skeleton className="h-7 w-20" /> : value}
      </div>
      {foot ? <div className="mt-2 text-xs text-ink-faint">{foot}</div> : null}
    </div>
  );
  return to ? (
    <Link to={to} className="block rounded-md">
      {body}
    </Link>
  ) : (
    body
  );
}

function PosDelta({ n, suffix }: { n: number; suffix: string }) {
  if (n <= 0) return <span>Không có {suffix}</span>;
  return (
    <span className="inline-flex items-center gap-1 text-ok">
      <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M6 9.5V2.5M3 5l3-3 3 3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="tabular font-medium">+{nf.format(n)}</span>
      <span className="text-ink-faint">{suffix}</span>
    </span>
  );
}

function Panel({
  title,
  children,
  action,
  className,
  flush,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <section className={cx('plate', className)}>
      <div className="flex items-center justify-between gap-3 border-b border-rule bg-surface-sunk px-4 py-2">
        <h2 className="field-label">{title}</h2>
        {action}
      </div>
      <div className={cx(!flush && 'p-4')}>{children}</div>
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm text-ink-soft">{children}</p>;
}

function MethodBars({ rows }: { rows: { method: string; amountVnd: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.amountVnd));
  return (
    <ul className="space-y-2.5">
      {[...rows]
        .sort((a, b) => b.amountVnd - a.amountVnd)
        .map((r) => (
          <li key={r.method}>
            <div className="mb-1 flex items-center justify-between text-sm">
              <span className="text-ink-soft">{METHOD_VI[r.method] ?? r.method}</span>
              <span className="tabular font-medium text-ink">{compactVnd(r.amountVnd)}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-sunk">
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${Math.max(3, (r.amountVnd / max) * 100)}%` }}
              />
            </div>
          </li>
        ))}
    </ul>
  );
}
