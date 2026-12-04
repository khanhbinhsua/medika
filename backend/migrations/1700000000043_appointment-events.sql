-- Up Migration

-- #14 — Lịch sử thay đổi lịch hẹn (S08). Nhật ký truy cập (audit_logs) đã che nội dung
-- thay đổi lịch (`[REDACTED]`) vì lý do khám là PHI, nên không xem được ai đổi giờ từ X→Y.
-- Bảng này ghi riêng các thay đổi KHÔNG phải PHI — đổi giờ/phòng/trạng thái/huỷ — để hiển
-- thị dòng thời gian cho người dùng. KHÔNG lưu lý do khám/lý do huỷ (vẫn nằm mã hoá ở bảng
-- appointments). Quyền tái dùng `appointment:read`.

CREATE TABLE appointment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('created', 'rescheduled', 'status_changed', 'cancelled')),
  old_start timestamptz,
  new_start timestamptz,
  old_end timestamptz,
  new_end timestamptz,
  old_room text,
  new_room text,
  old_status text,
  new_status text,
  actor_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX appointment_events_idx ON appointment_events(appointment_id, created_at);

-- Down Migration

DROP TABLE IF EXISTS appointment_events;
