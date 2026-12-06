import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { fetchPublicBranches, fetchSlots, submitBooking } from '../lib/booking';
import { getErrorMessage } from '../lib/api-client';
import { Button, Field, Input, Alert, Skeleton, cx } from '../components/ui';

const vnTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });

function todayVN(): string {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
}

function Leaf() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" aria-hidden="true">
      <path d="M12 21c-5-1-8-5-8-11 0-3 1-6 1-6s4 1 7 4 4 7 3 12c0 0-2-2-3-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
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
    mutationFn: () => submitBooking({ branchId, start: slot, fullName: fullName.trim(), phone: phone.trim(), note: note.trim() || undefined }),
    onSuccess: () => setDone(true),
  });

  const valid = !!(branchId && slot && fullName.trim() && phone.trim().length >= 6);
  const step = (n: number, label: string, active: boolean, ok: boolean) => (
    <div className="flex items-center gap-2">
      <span className={cx('flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold',
        ok ? 'bg-accent text-white' : active ? 'bg-accent-wash text-accent ring-1 ring-accent' : 'bg-surface-sunk text-ink-faint')}>
        {ok ? '✓' : n}
      </span>
      <span className={cx('text-xs', active || ok ? 'text-ink' : 'text-ink-faint')}>{label}</span>
    </div>
  );

  return (
    <div className="theme-spa min-h-full px-4 py-10 sm:py-14">
      <div className="mx-auto max-w-lg">
        {/* Hero */}
        <div className="mb-7 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-accent-wash text-accent shadow-[var(--shadow-1)]">
            <Leaf />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Đặt lịch làm đẹp</h1>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-ink-soft">
            Chọn chi nhánh và khung giờ thuận tiện — đội ngũ của chúng tôi sẽ gọi xác nhận và tư vấn miễn phí cho bạn.
          </p>
        </div>

        {done ? (
          <div className="plate overflow-hidden p-0">
            <div className="bg-accent-wash px-8 py-10 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-accent text-3xl text-white shadow-[var(--shadow-2)]">✓</div>
              <h2 className="mt-4 text-lg font-semibold text-ink">Đã gửi yêu cầu đặt lịch!</h2>
              <p className="mx-auto mt-1.5 max-w-xs text-sm text-ink-soft">
                Chúng tôi sẽ liên hệ số <span className="tabular font-medium text-ink">{phone}</span> để xác nhận trong thời gian sớm nhất. Cảm ơn bạn đã tin tưởng 💕
              </p>
            </div>
            <div className="p-5 text-center">
              <Button variant="ghost" onClick={() => { setDone(false); setSlot(''); setFullName(''); setPhone(''); setNote(''); }}>
                Đặt thêm lịch khác
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); if (valid) submit.mutate(); }} className="plate space-y-5 p-6">
            {/* Chỉ dẫn bước */}
            <div className="flex items-center justify-between gap-1 border-b border-rule pb-4">
              {step(1, 'Chi nhánh', !branchId, !!branchId)}
              <span className="h-px flex-1 bg-rule" />
              {step(2, 'Giờ hẹn', !!branchId && !slot, !!slot)}
              <span className="h-px flex-1 bg-rule" />
              {step(3, 'Thông tin', !!slot, valid && !submit.isPending)}
            </div>

            {submit.isError && <Alert>{getErrorMessage(submit.error)}</Alert>}

            <Field label="Chi nhánh">
              <select
                value={branchId}
                onChange={(e) => { setBranchId(e.target.value); setSlot(''); }}
                className="input-focus h-11 w-full rounded-lg border border-rule-strong bg-surface px-3 text-sm text-ink"
                required
              >
                <option value="">— Chọn chi nhánh gần bạn —</option>
                {branches.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>

            <Field label="Ngày mong muốn">
              <Input type="date" min={todayVN()} value={date} onChange={(e) => { setDate(e.target.value); setSlot(''); }} required className="h-11 rounded-lg" />
            </Field>

            {branchId && (
              <div>
                <div className="field-label mb-2">Khung giờ còn chỗ</div>
                {slots.isLoading ? (
                  <Skeleton className="h-20" />
                ) : (slots.data ?? []).length === 0 ? (
                  <p className="rounded-lg border border-dashed border-rule-strong bg-surface-sunk px-3 py-5 text-center text-sm text-ink-soft">
                    Ngày này đã kín chỗ 🌸 — bạn chọn giúp ngày khác nhé.
                  </p>
                ) : (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {slots.data!.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSlot(s)}
                        className={cx(
                          'tabular rounded-lg border px-2 py-2.5 text-sm font-medium transition-all',
                          slot === s
                            ? 'border-accent bg-accent text-white shadow-[var(--shadow-1)]'
                            : 'border-rule-strong bg-surface text-ink hover:border-accent hover:bg-accent-wash',
                        )}
                      >
                        {vnTime(s)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Họ và tên"><Input value={fullName} onChange={(e) => setFullName(e.target.value)} required placeholder="Nguyễn Thị A" className="h-11 rounded-lg" /></Field>
              <Field label="Số điện thoại"><Input value={phone} onChange={(e) => setPhone(e.target.value)} required inputMode="tel" placeholder="09xxxxxxxx" className="h-11 rounded-lg" /></Field>
            </div>
            <Field label="Nhu cầu / dịch vụ quan tâm (tuỳ chọn)"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: tư vấn trị mụn, trẻ hoá da…" className="h-11 rounded-lg" /></Field>

            <Button type="submit" className="h-12 w-full rounded-lg text-base" loading={submit.isPending} disabled={!valid}>
              Gửi yêu cầu đặt lịch
            </Button>
            <p className="text-center text-xs text-ink-faint">Thông tin của bạn được bảo mật và chỉ dùng để liên hệ đặt lịch.</p>
          </form>
        )}

        <p className="mt-6 text-center text-xs text-ink-faint">Đặt lịch trực tuyến · phản hồi trong giờ làm việc</p>
      </div>
    </div>
  );
}
