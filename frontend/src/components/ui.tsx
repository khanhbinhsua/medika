import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import { forwardRef } from 'react';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

// ── Button ────────────────────────────────────────────────────────────

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'ghost' | 'danger';
  loading?: boolean;
};

export function Button({ variant = 'primary', loading, className, children, disabled, ...rest }: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-md px-4 h-10 text-sm font-medium ' +
    'transition-[background-color,border-color,color,box-shadow,transform,filter] duration-150 ' +
    'disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none';

  const variants = {
    primary: 'btn-primary border border-transparent',
    ghost: 'border border-rule-strong bg-surface text-ink float-1 hover:bg-surface-sunk hover:border-ink-faint active:translate-y-px',
    danger: 'border border-danger/40 text-danger hover:bg-danger-wash active:translate-y-px',
  };

  return (
    <button className={cx(base, variants[variant], className)} disabled={disabled || loading} {...rest}>
      {loading && <Spinner />}
      {children}
    </button>
  );
}

function Spinner() {
  return (
    <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path d="M14.5 8A6.5 6.5 0 0 0 8 1.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

// ── Field + Input ─────────────────────────────────────────────────────

type InputProps = InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean };

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, invalid, ...rest },
  ref,
) {
  return (
    <input
      ref={ref}
      className={cx(
        'input-focus h-10 w-full rounded-md border bg-surface px-3 text-sm text-ink placeholder:text-ink-faint',
        'transition-[border-color,box-shadow] duration-150',
        invalid ? 'border-danger' : 'border-rule-strong hover:border-ink-faint',
        className,
      )}
      {...rest}
    />
  );
});

/**
 * Ô nhập tiền VND: hiện số nhóm hàng nghìn (1.500.000) khi gõ, nhưng báo ra chuỗi
 * CHỈ GỒM CHỮ SỐ qua onValueChange để lưu/parse như trước. Dùng cho mọi ô nhập tiền.
 */
type MoneyInputProps = Omit<InputProps, 'value' | 'onChange' | 'inputMode'> & {
  value: string | number | null | undefined;
  onValueChange: (digits: string) => void;
};
export function MoneyInput({ value, onValueChange, ...rest }: MoneyInputProps) {
  const raw = value === null || value === undefined ? '' : String(value).replace(/[^\d]/g, '');
  const display = raw ? Number(raw).toLocaleString('vi-VN') : '';
  return (
    <Input
      {...rest}
      inputMode="numeric"
      value={display}
      onChange={(e) => onValueChange(e.target.value.replace(/[^\d]/g, ''))}
    />
  );
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <div className="mt-1.5">{children}</div>
      {error ? (
        <p className="mt-1.5 text-xs text-danger">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-ink-faint">{hint}</p>
      ) : null}
    </label>
  );
}

// ── Alert ─────────────────────────────────────────────────────────────

export function Alert({ tone = 'danger', children }: { tone?: 'danger' | 'warn' | 'ok'; children: ReactNode }) {
  const tones = {
    danger: 'border-danger/35 bg-danger-wash text-danger border-l-danger',
    warn: 'border-warn/35 bg-warn-wash text-warn border-l-warn',
    ok: 'border-ok/35 bg-ok-wash text-ok border-l-ok',
  };
  return (
    <div role="alert" className={cx('rounded-md border border-l-[3px] px-3 py-2.5 text-sm', tones[tone])}>
      {children}
    </div>
  );
}

// ── Badge ─────────────────────────────────────────────────────────────

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'accent' | 'danger' | 'warn' | 'ok'; children: ReactNode }) {
  const tones = {
    neutral: 'border-rule-strong text-ink-soft',
    accent: 'border-accent/40 bg-accent-wash text-accent-deep',
    danger: 'border-danger/40 bg-danger-wash text-danger',
    warn: 'border-warn/40 bg-warn-wash text-warn',
    ok: 'border-ok/40 bg-ok-wash text-ok',
  };
  return (
    <span
      className={cx(
        'inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider',
        tones[tone],
      )}
    >
      {children}
    </span>
  );
}

// ── Data plate: nhãn kiểu tem mẫu bệnh phẩm ───────────────────────────

export function DataPlate({ label, value, mono = true }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="field-label">{label}</div>
      <div className={cx('mt-0.5 truncate text-sm text-ink', mono && 'tabular')}>{value || '—'}</div>
    </div>
  );
}

// ── Skeleton ──────────────────────────────────────────────────────────

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('shimmer rounded-md', className)} />;
}

/** Nhiều dòng skeleton — trạng thái tải danh sách thống nhất toàn app. */
export function LoadingRows({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cx('space-y-2 p-4', className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-5 w-full" />
      ))}
    </div>
  );
}

// ── Empty state ───────────────────────────────────────────────────────

/** Biểu tượng "khay rỗng" mặc định — nét mảnh hợp ngôn ngữ khí cụ. */
function EmptyGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8.5 6.2 4.5h11.6L20 8.5M4 8.5v9A1.5 1.5 0 0 0 5.5 19h13a1.5 1.5 0 0 0 1.5-1.5v-9M4 8.5h5l1.2 2h3.6l1.2-2h5" />
    </svg>
  );
}

/**
 * Trạng thái rỗng dùng chung: icon + tiêu đề + gợi ý + hành động (tuỳ chọn).
 * Thay cho các dòng "<p>Chưa có…</p>" rải rác để mọi danh sách rỗng trông đồng nhất.
 * Truyền icon={null} để bỏ icon (empty inline nhỏ).
 */
export function EmptyState({
  title,
  hint,
  icon,
  action,
  className,
}: {
  title: string;
  hint?: string;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
      {icon !== null && (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-surface-sunk text-ink-faint">
          {icon ?? <EmptyGlyph />}
        </div>
      )}
      <p className="text-sm font-medium text-ink-soft">{title}</p>
      {hint ? <p className="mt-1 max-w-xs text-xs text-ink-faint">{hint}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
