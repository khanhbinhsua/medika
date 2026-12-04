import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  fetchAppointmentHistory,
  APPOINTMENT_EVENT_LABELS,
  APPOINTMENT_STATUS_LABELS,
  formatDateTime,
} from '../lib/clinical';
import type { AppointmentEvent } from '../lib/clinical';

/**
 * Dòng thời gian thay đổi của một lịch hẹn (#14) — tải LƯỜI khi bấm mở, giống
 * ReminderStatus, để danh sách nhiều lịch không bắn hàng loạt request lúc tải.
 */
export function AppointmentHistory({ appointmentId }: { appointmentId: string }) {
  const [open, setOpen] = useState(false);

  const { data, isPending } = useQuery({
    queryKey: ['appointment-history', appointmentId],
    queryFn: () => fetchAppointmentHistory(appointmentId),
    enabled: open,
  });

  return (
    <div className="mt-2">
      <button
        onClick={() => setOpen((v) => !v)}
        className="text-xs text-accent hover:underline"
        aria-expanded={open}
      >
        {open ? 'Ẩn lịch sử' : 'Lịch sử thay đổi'}
      </button>

      {open && (
        <div className="mt-1.5">
          {isPending ? (
            <span className="text-xs text-ink-faint">Đang tải…</span>
          ) : data && data.length > 0 ? (
            <ol className="space-y-1.5 border-l border-rule-strong pl-3">
              {data.map((e) => (
                <li key={e.id} className="text-xs text-ink-soft">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium text-ink">{APPOINTMENT_EVENT_LABELS[e.eventType]}</span>
                    <span className="tabular text-ink-faint">{formatDateTime(e.createdAt)}</span>
                    {e.actorName && <span className="text-ink-faint">· {e.actorName}</span>}
                  </div>
                  <div className="mt-0.5">{describe(e)}</div>
                </li>
              ))}
            </ol>
          ) : (
            <span className="text-xs text-ink-faint">Chưa có thay đổi nào được ghi nhận.</span>
          )}
        </div>
      )}
    </div>
  );
}

function describe(e: AppointmentEvent) {
  const parts: string[] = [];

  if (e.eventType === 'created') {
    if (e.newStart) parts.push(`Đặt lúc ${formatDateTime(e.newStart)}`);
    if (e.newRoom) parts.push(`phòng ${e.newRoom}`);
    return parts.join(' · ') || '—';
  }

  if (e.eventType === 'status_changed' || e.eventType === 'cancelled') {
    const from = e.oldStatus ? APPOINTMENT_STATUS_LABELS[e.oldStatus] : '—';
    const to = e.newStatus ? APPOINTMENT_STATUS_LABELS[e.newStatus] : '—';
    return `${from} → ${to}`;
  }

  // rescheduled: chỉ hiện trường thực sự đổi
  if (e.oldStart && e.newStart) parts.push(`Giờ: ${formatDateTime(e.oldStart)} → ${formatDateTime(e.newStart)}`);
  if (e.oldRoom !== e.newRoom && (e.oldRoom || e.newRoom)) {
    parts.push(`Phòng: ${e.oldRoom ?? '—'} → ${e.newRoom ?? '—'}`);
  }
  return parts.join(' · ') || 'Đã cập nhật';
}
