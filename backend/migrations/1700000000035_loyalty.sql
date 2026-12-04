-- Up Migration

-- Nhóm A #2 — Tích điểm (loyalty). VTTech: tích điểm theo chi tiêu, đổi điểm trừ vào đơn.
-- Quy tắc mặc định: tích 1 điểm mỗi 10.000đ thanh toán; đổi 1 điểm = 1.000đ. Nạp ví trả
-- trước KHÔNG tính điểm (xử lý ở Nhóm A #3). Số dư điểm = tổng points của loyalty_transactions.
-- Đổi điểm ghi 1 dòng order_adjustments(kind='points') + 1 giao dịch điểm âm; gỡ/huỷ → hoàn.

-- Cấu hình điểm (một dòng duy nhất, chỉnh được) — mẫu read-only như spending_tiers.
CREATE TABLE loyalty_settings (
  id                   text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  earn_per_vnd         bigint NOT NULL DEFAULT 10000 CHECK (earn_per_vnd > 0),   -- chi bao nhiêu đ được 1 điểm
  redeem_vnd_per_point bigint NOT NULL DEFAULT 1000  CHECK (redeem_vnd_per_point > 0), -- 1 điểm = bao nhiêu đ
  updated_at           timestamptz NOT NULL DEFAULT now()
);
INSERT INTO loyalty_settings (id) VALUES ('default');

-- Sổ cái điểm: points dương = tích, âm = đổi/trừ.
CREATE TABLE loyalty_transactions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  points     int NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('earn', 'redeem', 'adjust')),
  order_id   uuid REFERENCES orders(id) ON DELETE SET NULL,
  note       text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX loyalty_transactions_patient_idx ON loyalty_transactions(patient_id);
CREATE INDEX loyalty_transactions_order_idx ON loyalty_transactions(order_id) WHERE order_id IS NOT NULL;

-- Số điểm đã quy đổi trên một dòng giảm giá (để hoàn chính xác khi gỡ/huỷ, không phụ thuộc tỉ giá).
ALTER TABLE order_adjustments ADD COLUMN points int;

-- ── Quyền ── (đổi điểm vào đơn = billing:manage; loyalty:* để xem số dư + cộng/trừ tay)
INSERT INTO permissions (code, description) VALUES
  ('loyalty:read',   'Xem điểm tích lũy của khách'),
  ('loyalty:manage', 'Cộng/trừ điểm thủ công')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('admin','receptionist') AND p.code IN ('loyalty:read','loyalty:manage');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('sales','customer_care','doctor','nurse','auditor') AND p.code = 'loyalty:read';

-- Down Migration

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('loyalty:read','loyalty:manage'));
DELETE FROM permissions WHERE code IN ('loyalty:read','loyalty:manage');
ALTER TABLE order_adjustments DROP COLUMN IF EXISTS points;
DROP TABLE IF EXISTS loyalty_transactions;
DROP TABLE IF EXISTS loyalty_settings;
