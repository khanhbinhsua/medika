import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { fetchPublicBranches, fetchSlots, submitBooking } from '../lib/booking';
import { getErrorMessage } from '../lib/api-client';
import { Button, Field, Input, Alert, Skeleton, cx } from '../components/ui';
import { VoiceBot } from '../components/VoiceBot';
import { ConvAIBot } from '../components/ConvAIBot';

// Nếu đã cấu hình agent ElevenLabs → dùng trợ lý giọng nói server (giọng Việt
// thật, mọi máy nghe được). Chưa cấu hình → dùng bot Web Speech miễn phí.
const CONVAI_AGENT_ID = import.meta.env.VITE_ELEVENLABS_AGENT_ID?.trim();

// Font display kiểu editorial — dùng stack serif hệ thống, không thêm phụ thuộc / không gọi font bên thứ ba.
const DISPLAY = 'ui-serif, Georgia, "Times New Roman", serif';

const vnTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });

/** Giờ (0–23) theo múi giờ VN — để tách khung Sáng / Chiều. */
function vnHour(iso: string): number {
  return Number(
    new Date(iso).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 2),
  );
}

function todayVN(): string {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
}

export function PublicBookingPage() {
  const [branchId, setBranchId] = useState('');
  const [date, setDate] = useState(todayVN());
  const [slot, setSlot] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [done, setDone] = useState(false);

  const branches = useQuery({ queryKey: ['public-branches'], queryFn: fetchPublicBranches });
  const slots = useQuery({
    queryKey: ['public-slots', branchId, date],
    queryFn: () => fetchSlots(branchId, date),
    enabled: !!branchId && !!date,
  });

  const submit = useMutation({
    mutationFn: () =>
      submitBooking({ branchId, start: slot, fullName: fullName.trim(), phone: phone.trim(), note: note.trim() || undefined }),
    onSuccess: () => setDone(true),
  });

  const valid = !!(branchId && slot && fullName.trim() && phone.trim().length >= 6);

  const slotGroups = slots.data
    ? [
        { label: 'Buổi sáng', items: slots.data.filter((s) => vnHour(s) < 12) },
        { label: 'Buổi chiều', items: slots.data.filter((s) => vnHour(s) >= 12) },
      ].filter((g) => g.items.length > 0)
    : [];

  return (
    <div className="theme-spa relative min-h-full overflow-hidden px-4 py-8 sm:py-12 lg:py-16">
      {/* Nền trang trí mềm — khối mờ gợi không khí thư giãn */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-24 -top-24 h-72 w-72 rounded-full opacity-50 blur-3xl" style={{ background: 'rgb(246 214 224)' }} />
        <div className="absolute -right-20 top-40 h-80 w-80 rounded-full opacity-40 blur-3xl" style={{ background: 'rgb(250 230 212)' }} />
      </div>

      <div className="rise relative mx-auto grid max-w-5xl overflow-hidden rounded-[1.75rem] border border-rule bg-surface shadow-[var(--shadow-3)] lg:grid-cols-[0.8fr_1fr]">
        {/* ── Panel thương hiệu (desktop) ───────────────────────────── */}
        <aside
          className="relative hidden flex-col justify-between overflow-hidden p-9 text-white lg:flex"
          style={{ background: 'linear-gradient(155deg, rgb(164 78 108), rgb(110 44 72))' }}
        >
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
            <div className="absolute -bottom-20 -left-10 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
          </div>

          <div className="relative">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-sm">
              <Leaf />
            </div>
            <div className="mt-8 text-[11px] font-semibold uppercase tracking-[0.22em] text-white/70">
              Đặt lịch trực tuyến
            </div>
            <h1 className="mt-3 text-[2.1rem] font-semibold leading-[1.1] tracking-tight" style={{ fontFamily: DISPLAY }}>
              Dành thời gian<br />chăm sóc cho<br />chính mình
            </h1>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/80">
              Chọn chi nhánh và khung giờ thuận tiện. Đội ngũ chuyên viên sẽ gọi xác nhận và tư vấn miễn phí cho bạn.
            </p>
          </div>

          <ul className="relative mt-8 space-y-3.5">
            {[
              'Tư vấn miễn phí cùng chuyên viên',
              'Xác nhận nhanh qua điện thoại',
              'Thông tin được bảo mật tuyệt đối',
            ].map((t) => (
              <li key={t} className="flex items-center gap-3 text-sm text-white/90">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/15 ring-1 ring-white/25">
                  <Check />
                </span>
                {t}
              </li>
            ))}
          </ul>
        </aside>

        {/* ── Cột form ──────────────────────────────────────────────── */}
        <div className="p-6 sm:p-9">
          {/* Mini-hero cho mobile (panel trái bị ẩn) */}
          <div className="mb-7 text-center lg:hidden">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-wash text-accent shadow-[var(--shadow-1)]">
              <Leaf />
            </div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-accent">Đặt lịch trực tuyến</div>
            <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-ink" style={{ fontFamily: DISPLAY }}>
              Đặt lịch làm đẹp
            </h1>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-ink-soft">
              Chọn khung giờ thuận tiện — chúng tôi sẽ gọi xác nhận và tư vấn miễn phí.
            </p>
          </div>

          {done ? (
            <div className="rise flex flex-col items-center py-6 text-center">
              <div className="relative flex h-20 w-20 items-center justify-center">
                <span className="absolute inset-0 animate-ping rounded-full bg-accent/20" />
                <span className="relative flex h-20 w-20 items-center justify-center rounded-full bg-accent text-4xl text-white shadow-[var(--shadow-2)]">
                  ✓
                </span>
              </div>
              <h2 className="mt-5 text-xl font-semibold text-ink" style={{ fontFamily: DISPLAY }}>
                Đã gửi yêu cầu đặt lịch!
              </h2>
              <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-ink-soft">
                Chúng tôi sẽ liên hệ số <span className="tabular font-medium text-ink">{phone}</span> để xác nhận trong thời
                gian sớm nhất. Cảm ơn bạn đã tin tưởng&nbsp;💕
              </p>
              <Button
                variant="ghost"
                className="mt-6 rounded-xl"
                onClick={() => {
                  setDone(false);
                  setSlot('');
                  setFullName('');
                  setPhone('');
                  setNote('');
                }}
              >
                Đặt thêm lịch khác
              </Button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (valid) submit.mutate();
              }}
              className="space-y-5"
            >
              {/* Chỉ dẫn bước */}
              <div className="flex items-center gap-1">
                <StepDot n={1} active={!branchId} ok={!!branchId} label="Chi nhánh" />
                <Connector on={!!branchId} />
                <StepDot n={2} active={!!branchId && !slot} ok={!!slot} label="Giờ hẹn" />
                <Connector on={!!slot} />
                <StepDot n={3} active={!!slot} ok={valid && !submit.isPending} label="Thông tin" />
              </div>

              {submit.isError && <Alert>{getErrorMessage(submit.error)}</Alert>}

              <Field label="Chi nhánh">
                <select
                  value={branchId}
                  onChange={(e) => {
                    setBranchId(e.target.value);
                    setSlot('');
                  }}
                  className="input-focus h-11 w-full rounded-xl border border-rule-strong bg-surface px-3 text-sm text-ink"
                  required
                >
                  <option value="">— Chọn chi nhánh gần bạn —</option>
                  {branches.data?.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Ngày mong muốn">
                <Input
                  type="date"
                  min={todayVN()}
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setSlot('');
                  }}
                  required
                  className="h-11 rounded-xl"
                />
              </Field>

              {branchId && (
                <div>
                  <div className="field-label mb-2">Khung giờ còn chỗ</div>
                  {slots.isLoading ? (
                    <Skeleton className="h-20 rounded-xl" />
                  ) : slotGroups.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-rule-strong bg-surface-sunk px-3 py-6 text-center text-sm text-ink-soft">
                      Ngày này đã kín chỗ&nbsp;🌸 — bạn chọn giúp ngày khác nhé.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {slotGroups.map((g) => (
                        <div key={g.label}>
                          <div className="mb-1.5 text-[11px] font-medium text-ink-faint">{g.label}</div>
                          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                            {g.items.map((s) => (
                              <button
                                key={s}
                                type="button"
                                onClick={() => setSlot(s)}
                                className={cx(
                                  'tabular rounded-xl border px-2 py-2.5 text-sm font-medium transition-all duration-150',
                                  slot === s
                                    ? 'border-accent bg-accent text-white shadow-[var(--shadow-1)]'
                                    : 'border-rule-strong bg-surface text-ink hover:-translate-y-0.5 hover:border-accent hover:bg-accent-wash',
                                )}
                              >
                                {vnTime(s)}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Họ và tên">
                  <Input value={fullName} onChange={(e) => setFullName(e.target.value)} required placeholder="Nguyễn Thị A" className="h-11 rounded-xl" />
                </Field>
                <Field label="Số điện thoại">
                  <Input value={phone} onChange={(e) => setPhone(e.target.value)} required inputMode="tel" placeholder="09xxxxxxxx" className="h-11 rounded-xl" />
                </Field>
              </div>
              <Field label="Nhu cầu / dịch vụ quan tâm (tuỳ chọn)">
                <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: tư vấn trị mụn, trẻ hoá da…" className="h-11 rounded-xl" />
              </Field>

              <Button type="submit" className="h-12 w-full rounded-xl text-base" loading={submit.isPending} disabled={!valid}>
                Gửi yêu cầu đặt lịch
              </Button>
              <p className="flex items-center justify-center gap-1.5 text-center text-xs text-ink-faint">
                <Lock />
                Thông tin của bạn được bảo mật và chỉ dùng để liên hệ đặt lịch.
              </p>
            </form>
          )}
        </div>
      </div>

      <p className="relative mt-6 text-center text-xs text-ink-faint">Đặt lịch trực tuyến · phản hồi trong giờ làm việc</p>

      {CONVAI_AGENT_ID ? <ConvAIBot agentId={CONVAI_AGENT_ID} /> : <VoiceBot />}
    </div>
  );
}

// ── Chỉ dẫn bước ────────────────────────────────────────────────────

function StepDot({ n, active, ok, label }: { n: number; active: boolean; ok: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className={cx(
          'flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold transition-colors duration-200',
          ok ? 'bg-accent text-white' : active ? 'bg-accent-wash text-accent ring-1 ring-accent' : 'bg-surface-sunk text-ink-faint',
        )}
      >
        {ok ? '✓' : n}
      </span>
      <span className={cx('hidden text-xs sm:inline', active || ok ? 'text-ink' : 'text-ink-faint')}>{label}</span>
    </div>
  );
}

function Connector({ on }: { on: boolean }) {
  return (
    <span className="relative mx-1 h-px flex-1 bg-rule">
      <span className={cx('absolute inset-0 origin-left bg-accent transition-transform duration-300', on ? 'scale-x-100' : 'scale-x-0')} />
    </span>
  );
}

// ── Icon ────────────────────────────────────────────────────────────

function Leaf(): ReactNode {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" aria-hidden="true">
      <path
        d="M12 21c-5-1-8-5-8-11 0-3 1-6 1-6s4 1 7 4 4 7 3 12c0 0-2-2-3-6"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Check(): ReactNode {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true">
      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Lock(): ReactNode {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true" className="text-ink-faint">
      <rect x="3.5" y="7" width="9" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.3" />
      <path d="M5.5 7V5.5a2.5 2.5 0 0 1 5 0V7" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}
