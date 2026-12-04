-- Up Migration

-- Nhóm D #1 — Telesale (quản lý gọi điện). Chốt: có cả chiến dịch (gom khách, giao nhân viên,
-- theo dõi tiến độ/tỷ lệ chốt) + đầu việc gọi + nhật ký cuộc gọi + nhắc gọi lại. Danh bạ/PHI của
-- khách KHÔNG lặp ở đây — chỉ trỏ patient_id; nhân viên mở hồ sơ khách để lấy SĐT (ghi log PHI).

CREATE SEQUENCE telesale_campaign_code_seq START 1;

CREATE TABLE telesale_campaigns (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE DEFAULT ('TS-' || lpad(nextval('telesale_campaign_code_seq')::text, 5, '0')),
  name        text NOT NULL,
  description text,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  created_by  uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE telesale_tasks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid REFERENCES telesale_campaigns(id) ON DELETE CASCADE,   -- null = việc lẻ
  patient_id  uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'done')),
  outcome     text,                         -- kết quả cuộc gọi gần nhất
  converted   boolean NOT NULL DEFAULT false, -- đã chốt (phục vụ tỷ lệ chốt)
  callback_at timestamptz,                   -- hẹn gọi lại
  note        text,
  created_by  uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX telesale_tasks_campaign_idx ON telesale_tasks(campaign_id);
CREATE INDEX telesale_tasks_assignee_idx ON telesale_tasks(assigned_to, status);
CREATE INDEX telesale_tasks_callback_idx ON telesale_tasks(callback_at) WHERE status <> 'done';
CREATE UNIQUE INDEX telesale_tasks_campaign_patient_idx ON telesale_tasks(campaign_id, patient_id) WHERE campaign_id IS NOT NULL;

CREATE TABLE telesale_calls (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id     uuid NOT NULL REFERENCES telesale_tasks(id) ON DELETE CASCADE,
  outcome     text NOT NULL CHECK (outcome IN ('answered', 'no_answer', 'busy', 'refused', 'callback', 'converted', 'wrong_number')),
  note        text,
  callback_at timestamptz,
  called_by   uuid NOT NULL REFERENCES users(id),
  called_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX telesale_calls_task_idx ON telesale_calls(task_id, called_at DESC);

-- ── Quyền ── (manage cấp cho vai trò có patient:read để lấy được SĐT khi gọi)
INSERT INTO permissions (code, description) VALUES
  ('telesale:read',   'Xem chiến dịch / đầu việc telesale'),
  ('telesale:manage', 'Tạo chiến dịch, giao việc, ghi nhật ký cuộc gọi')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('admin','receptionist','customer_care') AND p.code IN ('telesale:read','telesale:manage');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('sales','auditor') AND p.code = 'telesale:read';

-- Down Migration

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('telesale:read','telesale:manage'));
DELETE FROM permissions WHERE code IN ('telesale:read','telesale:manage');
DROP TABLE IF EXISTS telesale_calls;
DROP TABLE IF EXISTS telesale_tasks;
DROP TABLE IF EXISTS telesale_campaigns;
DROP SEQUENCE IF EXISTS telesale_campaign_code_seq;
