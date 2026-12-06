import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchPhotos, PHOTO_CATEGORY_LABELS, type ClinicalPhoto } from '../lib/photos';
import { fetchAppointments, APPOINTMENT_STATUS_LABELS } from '../lib/clinical';
import { fetchPatientOrders, vnd, ORDER_STATUS_VI } from '../lib/billing';
import { useAuthStore } from '../stores/auth.store';
import { Badge, Skeleton, cx } from './ui';
import { PhotoImg, Lightbox } from './PhotosTab';

type Tone = 'accent' | 'ok' | 'neutral' | 'danger';
interface TimelineItem { date: Date; title: string; sub: string; tone: Tone }

const DOT: Record<Tone, string> = {
  accent: 'bg-accent', ok: 'bg-ok', neutral: 'bg-ink-faint', danger: 'bg-danger',
};

export function PatientOverview({ patientId }: { patientId: string }) {
  const can = useAuthStore((s) => s.can);
  const [lightbox, setLightbox] = useState<ClinicalPhoto | null>(null);

  const photos = useQuery({
    queryKey: ['photos', patientId, null],
    queryFn: () => fetchPhotos(patientId),
    enabled: can('photo:read'),
  });
  const appts = useQuery({
    queryKey: ['overview-appts', patientId],
    queryFn: () => fetchAppointments({ patientId, pageSize: 50 }),
    enabled: can('appointment:read'),
  });
  const orders = useQuery({
    queryKey: ['overview-orders', patientId],
    queryFn: () => fetchPatientOrders(patientId),
    enabled: can('billing:read'),
  });

  const recentPhotos = [...(photos.data ?? [])]
    .sort((a, b) => b.takenAt.localeCompare(a.takenAt))
    .slice(0, 8);

  const timeline: TimelineItem[] = [
    ...(appts.data?.data ?? []).map((a): TimelineItem => ({
      date: new Date(a.scheduledStart),
      title: `Lịch hẹn · ${a.doctorName}`,
      sub: `${APPOINTMENT_STATUS_LABELS[a.status] ?? a.status}${a.room ? ` · ${a.room}` : ''}`,
      tone: a.status === 'completed' ? 'ok' : a.status === 'cancelled' || a.status === 'no_show' ? 'danger' : 'accent',
    })),
    ...(orders.data ?? []).map((o): TimelineItem => ({
      date: new Date(o.createdAt),
      title: `Đơn ${o.code}`,
      sub: `${vnd(o.totalVnd)} · ${ORDER_STATUS_VI[o.status] ?? o.status}`,
      tone: o.status === 'paid' ? 'ok' : o.status === 'cancelled' ? 'neutral' : 'danger',
    })),
    ...(photos.data ?? []).map((p): TimelineItem => ({
      date: new Date(p.takenAt),
      title: `Ảnh ${PHOTO_CATEGORY_LABELS[p.category]}`,
      sub: p.bodyArea ?? 'Chưa phân vùng',
      tone: 'neutral',
    })),
  ]
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .slice(0, 12);

  const loading = photos.isLoading || appts.isLoading || orders.isLoading;
  const hasPhotos = recentPhotos.length > 0;
  const hasTimeline = timeline.length > 0;

  // Không có quyền xem gì thì ẩn hẳn.
  if (!can('photo:read') && !can('appointment:read') && !can('billing:read')) return null;

  return (
    <section className="plate">
      <h2 className="field-label border-b border-rule bg-surface-sunk px-4 py-2">Tổng quan</h2>
      <div className="space-y-5 p-4">
        {loading ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <>
            {/* Ảnh trước/sau gần đây */}
            {can('photo:read') && (
              hasPhotos ? (
                <div>
                  <div className="field-label mb-2">Ảnh trước/sau gần đây</div>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {recentPhotos.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setLightbox(p)}
                        className="relative w-28 shrink-0 overflow-hidden rounded-lg border border-rule"
                        title={`${p.bodyArea ?? ''} · ${p.takenAt}`}
                      >
                        <PhotoImg id={p.id} className="aspect-square w-full object-cover" alt={p.caption ?? ''} />
                        <span className="absolute left-1 top-1">
                          <Badge tone={p.category === 'after' ? 'ok' : p.category === 'before' ? 'neutral' : 'accent'}>
                            {PHOTO_CATEGORY_LABELS[p.category]}
                          </Badge>
                        </span>
                        <span className="tabular absolute inset-x-0 bottom-0 bg-ink/55 px-1 py-0.5 text-[10px] text-white">{p.takenAt}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-ink-soft">Chưa có ảnh trước/sau. Thêm ở tab <b>Hình ảnh</b> bên dưới.</p>
              )
            )}

            {/* Dòng thời gian liệu trình */}
            {hasTimeline && (
              <div>
                <div className="field-label mb-2">Dòng thời gian</div>
                <ul className="space-y-0">
                  {timeline.map((it, i) => (
                    <li key={i} className="flex gap-3">
                      <div className="flex flex-col items-center">
                        <span className={cx('mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full', DOT[it.tone])} />
                        {i < timeline.length - 1 && <span className="w-px flex-1 bg-rule" />}
                      </div>
                      <div className="flex-1 pb-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                          <span className="text-sm font-medium text-ink">{it.title}</span>
                          <span className="tabular text-xs text-ink-faint">{it.date.toLocaleDateString('vi-VN')}</span>
                        </div>
                        <div className="text-xs text-ink-soft">{it.sub}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {!hasTimeline && !hasPhotos && <p className="py-4 text-center text-sm text-ink-soft">Chưa có hoạt động nào.</p>}
          </>
        )}
      </div>
      {lightbox && <Lightbox photo={lightbox} onClose={() => setLightbox(null)} />}
    </section>
  );
}
