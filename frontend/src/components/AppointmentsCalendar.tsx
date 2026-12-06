import { useMemo, useState, type ComponentType } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  Calendar,
  dateFnsLocalizer,
  Views,
  type View,
  type Event as RbcEvent,
  type CalendarProps,
} from 'react-big-calendar';
import withDragAndDrop from 'react-big-calendar/lib/addons/dragAndDrop';
import {
  format, parse, getDay,
  startOfWeek, endOfWeek, startOfMonth, endOfMonth, startOfDay, endOfDay,
} from 'date-fns';
import { vi } from 'date-fns/locale';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import 'react-big-calendar/lib/addons/dragAndDrop/styles.css';
import { fetchAppointments, rescheduleAppointment, APPOINTMENT_STATUS_LABELS } from '../lib/clinical';
import type { Appointment } from '../lib/clinical';
import { fetchDoctors } from '../lib/booking';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Skeleton } from './ui';
import { getErrorMessage } from '../lib/api-client';

const localizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek: (date: Date) => startOfWeek(date, { weekStartsOn: 1 }),
  getDay,
  locales: { vi },
});

const messages = {
  date: 'Ngày', time: 'Giờ', event: 'Lịch hẹn', allDay: 'Cả ngày',
  week: 'Tuần', work_week: 'Tuần làm việc', day: 'Ngày', month: 'Tháng',
  previous: '‹', next: '›', yesterday: 'Hôm qua', tomorrow: 'Ngày mai',
  today: 'Hôm nay', agenda: 'Lịch trình',
  noEventsInRange: 'Không có lịch hẹn trong khoảng này.',
  showMore: (n: number) => `+${n} nữa`,
};

type Resource = { resourceId: string; resourceTitle: string };
type ApptEvent = RbcEvent & { resource: Appointment; resourceId: string };

const DnDCalendar = withDragAndDrop<ApptEvent, Resource>(
  Calendar as ComponentType<CalendarProps<ApptEvent, Resource>>,
);

// Màu ổn định theo bác sĩ/KTV (hash id → bảng màu) — nhìn lịch biết ngay ai phụ trách.
const PALETTE = ['#2563eb', '#16a34a', '#db2777', '#d97706', '#7c3aed', '#0891b2', '#dc2626', '#4f46e5', '#059669', '#ca8a04', '#e11d48', '#0d9488'];
function colorForDoctor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length] ?? '#2563eb';
}

function rangeFor(date: Date, view: View): { from: string; to: string } {
  if (view === Views.DAY) return { from: startOfDay(date).toISOString(), to: endOfDay(date).toISOString() };
  if (view === Views.WEEK) {
    return {
      from: startOfWeek(date, { weekStartsOn: 1 }).toISOString(),
      to: endOfWeek(date, { weekStartsOn: 1 }).toISOString(),
    };
  }
  return {
    from: new Date(startOfMonth(date).getTime() - 7 * 86_400_000).toISOString(),
    to: new Date(endOfMonth(date).getTime() + 7 * 86_400_000).toISOString(),
  };
}

export function AppointmentsCalendar({ doctorId, source }: { doctorId?: string; source?: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const canWrite = useAuthStore((s) => s.can)('appointment:write');
  const [date, setDate] = useState(new Date());
  const [view, setView] = useState<View>(Views.WEEK);

  const range = rangeFor(date, view);
  const params = {
    pageSize: 200,
    from: range.from,
    to: range.to,
    ...(doctorId ? { doctorId } : {}),
    ...(source ? { source } : {}),
  };

  const { data, isPending, isError, error } = useQuery({
    queryKey: ['appointments-cal', params],
    queryFn: () => fetchAppointments(params),
    placeholderData: keepPreviousData,
  });

  // Cột theo KTV chỉ bật ở chế độ Ngày và khi không lọc sẵn theo một bác sĩ.
  const byStaff = view === Views.DAY && !doctorId;
  const doctors = useQuery({ queryKey: ['doctors'], queryFn: fetchDoctors, enabled: byStaff });
  const resources: Resource[] | undefined = byStaff
    ? (doctors.data ?? []).map((d) => ({ resourceId: d.id, resourceTitle: d.fullName }))
    : undefined;

  const events: ApptEvent[] = useMemo(
    () =>
      (data?.data ?? []).map((a) => ({
        title: `${a.patientName} · ${a.doctorName}${a.room ? ` · ${a.room}` : ''}`,
        start: new Date(a.scheduledStart),
        end: new Date(a.scheduledEnd),
        resource: a,
        resourceId: a.doctorId,
      })),
    [data],
  );

  async function onReschedule(args: { event: ApptEvent; start: string | Date; end: string | Date; resourceId?: string | number }) {
    const a = args.event.resource;
    const start = new Date(args.start);
    const end = new Date(args.end);
    const nextDoctor = args.resourceId != null ? String(args.resourceId) : undefined;
    const body = {
      scheduledStart: start.toISOString(),
      scheduledEnd: end.toISOString(),
      ...(nextDoctor && nextDoctor !== a.doctorId ? { doctorId: nextDoctor } : {}),
    };
    try {
      await rescheduleAppointment(a.id, body);
      toast.success('Đã đổi lịch');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      void qc.invalidateQueries({ queryKey: ['appointments-cal'] });
    }
  }

  if (isError) return <Alert>{getErrorMessage(error)}</Alert>;

  return (
    <div className="plate p-3">
      <style>{CALENDAR_CSS}</style>
      {canWrite && (
        <p className="mb-2 text-xs text-ink-faint">
          Màu theo bác sĩ/KTV · kéo-thả thẻ để đổi giờ · chế độ <b>Ngày</b> hiện cột theo từng KTV (kéo sang cột khác để đổi người phụ trách).
        </p>
      )}
      {isPending && !data ? (
        <Skeleton className="h-[600px] w-full" />
      ) : (
        <div style={{ height: 640 }}>
          <DnDCalendar
            localizer={localizer}
            culture="vi"
            messages={messages}
            events={events}
            date={date}
            view={view}
            onNavigate={setDate}
            onView={setView}
            views={[Views.MONTH, Views.WEEK, Views.DAY]}
            popup
            {...(resources ? { resources, resourceIdAccessor: 'resourceId', resourceTitleAccessor: 'resourceTitle' } : {})}
            onSelectEvent={(e) => navigate(`/benh-nhan/${e.resource.patientId}`)}
            draggableAccessor={(e) => canWrite && e.resource.status !== 'cancelled' && e.resource.status !== 'completed'}
            resizableAccessor={() => canWrite}
            onEventDrop={canWrite ? onReschedule : undefined}
            onEventResize={canWrite ? onReschedule : undefined}
            eventPropGetter={(e: ApptEvent) => {
              const a = e.resource;
              const dim = a.status === 'cancelled' || a.status === 'no_show';
              return {
                style: {
                  backgroundColor: colorForDoctor(a.doctorId),
                  border: 'none',
                  fontSize: 12,
                  opacity: dim ? 0.45 : 1,
                  textDecoration: a.status === 'cancelled' ? 'line-through' : 'none',
                },
                title: `${a.patientName} · ${a.doctorName} · ${APPOINTMENT_STATUS_LABELS[a.status as keyof typeof APPOINTMENT_STATUS_LABELS]}${a.room ? ` · ${a.room}` : ''}`,
              };
            }}
            style={{ height: '100%' }}
          />
        </div>
      )}
    </div>
  );
}

/* Hoà sắc với theme sáng/tối qua biến CSS của app. */
const CALENDAR_CSS = `
.rbc-calendar { color: rgb(var(--ink)); }
.rbc-toolbar button { color: rgb(var(--ink)); border-color: rgb(var(--rule-strong)); }
.rbc-toolbar button:hover, .rbc-toolbar button:focus { background: rgb(var(--surface-sunk)); }
.rbc-toolbar button.rbc-active { background: rgb(var(--accent)); color: #fff; border-color: rgb(var(--accent)); }
.rbc-month-view, .rbc-time-view, .rbc-time-header, .rbc-header, .rbc-day-bg,
.rbc-month-row, .rbc-time-content, .rbc-timeslot-group, .rbc-day-slot,
.rbc-time-header-content, .rbc-time-gutter, .rbc-header + .rbc-header { border-color: rgb(var(--rule)); }
.rbc-off-range-bg { background: rgb(var(--surface-sunk)); }
.rbc-today { background: rgb(var(--accent-wash)); }
.rbc-event { color: #fff; }
.rbc-show-more { color: rgb(var(--accent)); }
.rbc-current-time-indicator { background: rgb(var(--danger)); }
.rbc-addons-dnd .rbc-addons-dnd-resize-ns-icon, .rbc-addons-dnd .rbc-addons-dnd-resize-ew-icon { border-color: rgba(255,255,255,0.7); }
`;
