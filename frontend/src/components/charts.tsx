/**
 * Bộ biểu đồ SVG nội bộ — không thêm thư viện, hoà sắc theme sáng/tối qua biến CSS của app.
 * Bảng màu phân loại (colorblind-safe, trùng với màu lịch hẹn để nhất quán toàn app).
 */
export const CHART_COLORS = [
  '#2563eb', '#16a34a', '#d97706', '#db2777', '#7c3aed', '#0891b2', '#dc2626', '#ca8a04', '#059669', '#4f46e5',
];
export const chartColor = (i: number): string => CHART_COLORS[i % CHART_COLORS.length] ?? '#2563eb';

export interface Slice { label: string; value: number }

/** Biểu đồ tròn (donut) part-to-whole + chú thích. */
export function Donut({
  data, size = 168, thickness = 24, format = (n: number) => String(n), centerLabel,
}: {
  data: Slice[];
  size?: number;
  thickness?: number;
  format?: (n: number) => string;
  centerLabel?: string;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let acc = 0;

  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0" role="img" aria-label="Biểu đồ tròn">
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--surface-sunk))" strokeWidth={thickness} />
          {total > 0 && data.map((d, i) => {
            const len = c * (d.value / total);
            const seg = (
              <circle
                key={d.label}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={chartColor(i)}
                strokeWidth={thickness}
                strokeDasharray={`${len} ${c - len}`}
                strokeDashoffset={-acc}
              />
            );
            acc += len;
            return seg;
          })}
        </g>
        <text x="50%" y="48%" textAnchor="middle" style={{ fontSize: 20, fontWeight: 600, fill: 'rgb(var(--ink))' }}>
          {centerLabel ?? format(total)}
        </text>
        <text x="50%" y="62%" textAnchor="middle" style={{ fontSize: 10, fill: 'rgb(var(--ink-faint))' }}>Tổng</text>
      </svg>
      <ul className="min-w-0 flex-1 space-y-1.5 text-sm">
        {data.map((d, i) => (
          <li key={d.label} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: chartColor(i) }} />
              <span className="truncate text-ink-soft">{d.label}</span>
            </span>
            <span className="flex shrink-0 items-baseline gap-2">
              <span className="tabular font-medium text-ink">{format(d.value)}</span>
              <span className="tabular w-10 text-right text-xs text-ink-faint">{total > 0 ? Math.round((d.value / total) * 100) : 0}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface TrendPoint { label: string; primary: number; secondary?: number }

/** Biểu đồ đường xu hướng: vùng tô cho chuỗi chính + đường cho chuỗi phụ (tuỳ chọn). */
export function TrendLine({
  data, primaryLabel, secondaryLabel, height = 160,
}: {
  data: TrendPoint[];
  primaryLabel: string;
  secondaryLabel?: string;
  height?: number;
}) {
  const W = 600;
  const H = height;
  const padT = 12;
  const padB = 22;
  const n = data.length;
  const max = Math.max(1, ...data.map((d) => Math.max(d.primary, d.secondary ?? 0)));
  const x = (i: number) => (n <= 1 ? W / 2 : (i / (n - 1)) * (W - 8) + 4);
  const y = (v: number) => padT + (1 - v / max) * (H - padT - padB);

  const line = (key: 'primary' | 'secondary') =>
    data.map((d, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y((key === 'primary' ? d.primary : d.secondary) ?? 0).toFixed(1)}`).join(' ');
  const area = `${line('primary')} L ${x(n - 1).toFixed(1)} ${H - padB} L ${x(0).toFixed(1)} ${H - padB} Z`;
  const hasSecondary = secondaryLabel != null && data.some((d) => d.secondary != null);

  return (
    <div>
      <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Biểu đồ xu hướng">
        {[0.5].map((f) => (
          <line key={f} x1={0} x2={W} y1={padT + f * (H - padT - padB)} y2={padT + f * (H - padT - padB)} stroke="rgb(var(--rule))" strokeWidth={1} strokeDasharray="3 3" />
        ))}
        <path d={area} fill="rgb(var(--accent))" opacity={0.12} />
        <path d={line('primary')} fill="none" stroke="rgb(var(--accent))" strokeWidth={2} />
        {hasSecondary && <path d={line('secondary')} fill="none" stroke={CHART_COLORS[1]} strokeWidth={2} strokeDasharray="4 3" />}
      </svg>
      <div className="mt-1 flex items-center justify-between">
        <div className="flex gap-3 text-xs text-ink-soft">
          <span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm" style={{ backgroundColor: 'rgb(var(--accent))' }} />{primaryLabel}</span>
          {hasSecondary && <span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm" style={{ backgroundColor: CHART_COLORS[1] }} />{secondaryLabel}</span>}
        </div>
        <div className="tabular flex gap-4 text-[10px] text-ink-faint">
          <span>{data[0]?.label}</span>
          <span>{data[data.length - 1]?.label}</span>
        </div>
      </div>
    </div>
  );
}
