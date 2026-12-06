import { sql, type SelectQueryBuilder } from 'kysely';
import { db } from '../../db/index.js';
import type { Database } from '../../db/types.js';

/**
 * TẤT CẢ báo cáo ở đây là số liệu TỔNG HỢP trên các cột KHÔNG mã hoá
 * (status, gender, *_id, *_date, created_at, room...). KHÔNG bao giờ giải mã
 * PHI của từng dòng, KHÔNG trả về danh sách có định danh bệnh nhân. Nhờ vậy
 * báo cáo không phải là "disclosure" PHI — không cần ghi phi_access_log, và
 * xuất file cũng an toàn để chia sẻ trong nội bộ.
 *
 * Tên bác sĩ/nhân viên KHÔNG phải PHI (thông tin nhân sự), nên được phép hiển
 * thị trong báo cáo năng suất.
 */

export interface Overview {
  activePatients: number;
  newPatientsLast30d: number;
  appointmentsUpcoming: number;
  appointmentsCompletedLast30d: number;
  activePrescriptions: number;
  documentsTotal: number;
}

export async function overview(): Promise<Overview> {
  const now = new Date();
  const days30 = new Date(now.getTime() - 30 * 86_400_000);

  const [patients, newPatients, upcoming, completed, rx, docs] = await Promise.all([
    count(db.selectFrom('patients').where('deleted_at', 'is', null).where('status', '=', 'active')),
    count(db.selectFrom('patients').where('deleted_at', 'is', null).where('created_at', '>=', days30)),
    count(
      db
        .selectFrom('appointments')
        .where('scheduled_start', '>=', now)
        .where('status', 'in', ['scheduled', 'confirmed']),
    ),
    count(
      db.selectFrom('appointments').where('status', '=', 'completed').where('scheduled_start', '>=', days30),
    ),
    count(db.selectFrom('prescriptions').where('status', '=', 'active')),
    count(db.selectFrom('documents').where('deleted_at', 'is', null)),
  ]);

  return {
    activePatients: patients,
    newPatientsLast30d: newPatients,
    appointmentsUpcoming: upcoming,
    appointmentsCompletedLast30d: completed,
    activePrescriptions: rx,
    documentsTotal: docs,
  };
}

export interface StatusCount {
  status: string;
  count: number;
}

/** Phân bố lịch hẹn theo trạng thái trong khoảng thời gian. */
export async function appointmentsByStatus(from: Date, to: Date): Promise<StatusCount[]> {
  const rows = await db
    .selectFrom('appointments')
    .select(['status', (eb) => eb.fn.countAll<string>().as('count')])
    .where('scheduled_start', '>=', from)
    .where('scheduled_start', '<=', to)
    .groupBy('status')
    .orderBy('status')
    .execute();

  return rows.map((r) => ({ status: r.status, count: Number(r.count) }));
}

export interface TimelinePoint {
  day: string;
  total: number;
  completed: number;
  cancelled: number;
  noShow: number;
}

/** Số lịch hẹn theo từng ngày — cho biểu đồ đường xu hướng. */
export async function appointmentsTimeline(from: Date, to: Date): Promise<TimelinePoint[]> {
  const rows = await sql<{
    day: Date;
    total: string;
    completed: string;
    cancelled: string;
    no_show: string;
  }>`
    SELECT date_trunc('day', scheduled_start) AS day,
           count(*)::text AS total,
           count(*) FILTER (WHERE status = 'completed')::text AS completed,
           count(*) FILTER (WHERE status = 'cancelled')::text AS cancelled,
           count(*) FILTER (WHERE status = 'no_show')::text AS no_show
    FROM appointments
    WHERE scheduled_start >= ${from} AND scheduled_start <= ${to}
    GROUP BY 1
    ORDER BY 1
  `.execute(db);

  return rows.rows.map((r) => ({
    day: r.day.toISOString().slice(0, 10),
    total: Number(r.total),
    completed: Number(r.completed),
    cancelled: Number(r.cancelled),
    noShow: Number(r.no_show),
  }));
}

export interface ProviderProductivity {
  doctorId: string;
  doctorName: string;
  appointments: number;
  completed: number;
  prescriptions: number;
}

/** Năng suất theo bác sĩ. Tên bác sĩ là thông tin nhân sự, không phải PHI. */
export async function providerProductivity(from: Date, to: Date): Promise<ProviderProductivity[]> {
  const rows = await sql<{
    doctor_id: string;
    doctor_name: string;
    appointments: string;
    completed: string;
    prescriptions: string;
  }>`
    SELECT u.id AS doctor_id,
           u.full_name AS doctor_name,
           count(DISTINCT a.id)::text AS appointments,
           count(DISTINCT a.id) FILTER (WHERE a.status = 'completed')::text AS completed,
           count(DISTINCT pr.id)::text AS prescriptions
    FROM users u
    JOIN roles r ON r.id = u.role_id AND r.name = 'doctor'
    LEFT JOIN appointments a ON a.doctor_id = u.id AND a.scheduled_start >= ${from} AND a.scheduled_start <= ${to}
    LEFT JOIN prescriptions pr ON pr.prescriber_id = u.id AND pr.prescribed_at >= ${from} AND pr.prescribed_at <= ${to}
    GROUP BY u.id, u.full_name
    ORDER BY count(DISTINCT a.id) DESC
  `.execute(db);

  return rows.rows.map((r) => ({
    doctorId: r.doctor_id,
    doctorName: r.doctor_name,
    appointments: Number(r.appointments),
    completed: Number(r.completed),
    prescriptions: Number(r.prescriptions),
  }));
}

// ── Báo cáo tài chính (#14) — thực thu, dòng tiền, công nợ. Số tổng hợp, không PHI. ──

export interface FinanceSummary {
  revenueVnd: number;          // thực thu (payments) trong kỳ
  cashInVnd: number;           // thu tiền mặt (sổ quỹ) trong kỳ
  cashOutVnd: number;          // chi tiền mặt (sổ quỹ) trong kỳ
  cashNetVnd: number;
  customerReceivableVnd: number;  // công nợ khách còn lại (snapshot, mọi thời điểm)
  supplierPayableVnd: number;     // công nợ phải trả NCC còn lại (snapshot)
  revenueByMethod: { method: string; amountVnd: number }[];
}

export async function financeSummary(from: Date, to: Date): Promise<FinanceSummary> {
  const [rev, byMethod, cash, recv, pay] = await Promise.all([
    db.selectFrom('payments').select((eb) => eb.fn.sum<string>('amount_vnd').as('s')).where('paid_at', '>=', from).where('paid_at', '<=', to).executeTakeFirst(),
    db.selectFrom('payments').select(['method', (eb) => eb.fn.sum<string>('amount_vnd').as('s')]).where('paid_at', '>=', from).where('paid_at', '<=', to).groupBy('method').execute(),
    db.selectFrom('cash_entries').select([
      (eb) => eb.fn.sum(sql<number>`CASE WHEN direction = 'in' THEN amount_vnd ELSE 0 END`).as('i'),
      (eb) => eb.fn.sum(sql<number>`CASE WHEN direction = 'out' THEN amount_vnd ELSE 0 END`).as('o'),
    ]).where('entry_date', '>=', from).where('entry_date', '<=', to).executeTakeFirst(),
    sql<{ v: string }>`
      SELECT COALESCE(SUM(o.total_vnd - COALESCE(p.paid, 0)), 0)::text AS v
      FROM orders o
      LEFT JOIN (SELECT order_id, SUM(amount_vnd) AS paid FROM payments GROUP BY order_id) p ON p.order_id = o.id
      WHERE o.status IN ('unpaid', 'partial')
    `.execute(db),
    db.selectFrom('supplier_invoices').select((eb) => eb.fn.sum(sql<number>`amount_vnd - paid_vnd`).as('s')).where('status', 'in', ['open', 'partial']).executeTakeFirst(),
  ]);

  const cashIn = Number(cash?.i ?? 0);
  const cashOut = Number(cash?.o ?? 0);
  const methodVi: Record<string, string> = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', card: 'Thẻ', prepaid: 'Ví trả trước', other: 'Khác' };
  return {
    revenueVnd: Number(rev?.s ?? 0),
    cashInVnd: cashIn,
    cashOutVnd: cashOut,
    cashNetVnd: cashIn - cashOut,
    customerReceivableVnd: Number(recv.rows[0]?.v ?? 0),
    supplierPayableVnd: Number(pay?.s ?? 0),
    revenueByMethod: byMethod.map((m) => ({ method: methodVi[m.method] ?? m.method, amountVnd: Number(m.s) })),
  };
}

export async function exportFinanceSummaryCsv(from: Date, to: Date): Promise<string> {
  const f = await financeSummary(from, to);
  return toCsv(
    ['Chỉ tiêu', 'Giá trị (VND)'],
    [
      ['Thực thu trong kỳ', f.revenueVnd],
      ['Thu tiền mặt (sổ quỹ)', f.cashInVnd],
      ['Chi tiền mặt (sổ quỹ)', f.cashOutVnd],
      ['Chênh lệch quỹ', f.cashNetVnd],
      ['Công nợ khách còn lại', f.customerReceivableVnd],
      ['Công nợ phải trả NCC', f.supplierPayableVnd],
      ...f.revenueByMethod.map((m) => [`Thực thu · ${m.method}`, m.amountVnd] as [string, number]),
    ],
  );
}

// ── Hiệu quả marketing theo nguồn — số tổng hợp, không PHI ──────────────────

export interface MarketingSourceRow {
  source: string;        // nguồn tiếp cận (facebook/zalo/google/walk_in/… hoặc 'unknown')
  newPatients: number;   // khách mới (theo patients.created_at) trong kỳ
  payingPatients: number;// khách có phát sinh thanh toán trong kỳ
  revenueVnd: number;    // thực thu (payments) trong kỳ từ khách thuộc nguồn này
}

/**
 * Quy doanh thu về NGUỒN tiếp cận của bệnh nhân. "Khách mới" đếm theo ngày tạo hồ sơ
 * trong kỳ; "thực thu"/"khách có thanh toán" đếm theo payments trong kỳ (bất kể khách
 * tới từ bao giờ) — hai lăng kính khác nhau, đã ghi rõ ở nhãn cột.
 */
export async function marketingBySource(from: Date, to: Date): Promise<MarketingSourceRow[]> {
  const [created, paid] = await Promise.all([
    sql<{ source: string; c: string }>`
      SELECT COALESCE(NULLIF(source, ''), 'unknown') AS source, count(*)::text AS c
      FROM patients
      WHERE deleted_at IS NULL AND created_at >= ${from} AND created_at <= ${to}
      GROUP BY 1
    `.execute(db),
    sql<{ source: string; paying: string; rev: string }>`
      SELECT COALESCE(NULLIF(pt.source, ''), 'unknown') AS source,
             count(DISTINCT pt.id)::text AS paying,
             COALESCE(SUM(pay.amount_vnd), 0)::text AS rev
      FROM payments pay
      JOIN orders o ON o.id = pay.order_id
      JOIN patients pt ON pt.id = o.patient_id
      WHERE pay.paid_at >= ${from} AND pay.paid_at <= ${to}
      GROUP BY 1
    `.execute(db),
  ]);
  const map = new Map<string, MarketingSourceRow>();
  for (const r of created.rows) {
    map.set(r.source, { source: r.source, newPatients: Number(r.c), payingPatients: 0, revenueVnd: 0 });
  }
  for (const r of paid.rows) {
    const cur = map.get(r.source) ?? { source: r.source, newPatients: 0, payingPatients: 0, revenueVnd: 0 };
    cur.payingPatients = Number(r.paying);
    cur.revenueVnd = Number(r.rev);
    map.set(r.source, cur);
  }
  return [...map.values()].sort((a, b) => b.revenueVnd - a.revenueVnd || b.newPatients - a.newPatients);
}

export async function exportMarketingSourceCsv(from: Date, to: Date): Promise<string> {
  const rows = await marketingBySource(from, to);
  return toCsv(
    ['Nguồn', 'Khách mới trong kỳ', 'Khách có thanh toán', 'Thực thu (VND)'],
    rows.map((r) => [r.source, r.newPatients, r.payingPatients, r.revenueVnd]),
  );
}

// ── Xuất CSV (mở được bằng Excel) ─────────────────────────────────────

/**
 * CSV cho Excel: BOM UTF-8 ở đầu để Excel đọc đúng tiếng Việt, escape đúng
 * dấu phẩy/nháy/xuống dòng. Chỉ chứa số liệu tổng hợp — không PHI.
 */
export function toCsv(headers: string[], rows: Array<Array<string | number>>): string {
  const escape = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))];
  return '﻿' + lines.join('\r\n');
}

export async function exportProviderProductivityCsv(from: Date, to: Date): Promise<string> {
  const data = await providerProductivity(from, to);
  return toCsv(
    ['Bác sĩ', 'Tổng lịch hẹn', 'Đã hoàn thành', 'Đơn thuốc'],
    data.map((d) => [d.doctorName, d.appointments, d.completed, d.prescriptions]),
  );
}

export async function exportAppointmentsTimelineCsv(from: Date, to: Date): Promise<string> {
  const data = await appointmentsTimeline(from, to);
  return toCsv(
    ['Ngày', 'Tổng', 'Hoàn thành', 'Đã huỷ', 'Không đến'],
    data.map((d) => [d.day, d.total, d.completed, d.cancelled, d.noShow]),
  );
}

// ── nội bộ ────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function count(query: SelectQueryBuilder<Database, keyof Database, any>): Promise<number> {
  const row = await query.select((eb) => eb.fn.countAll<string>().as('c')).executeTakeFirstOrThrow();
  return Number(row.c);
}
