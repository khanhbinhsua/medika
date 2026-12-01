-- Up Migration

-- Nhóm A #1 — Voucher / mã giảm giá (VTTech: voucher theo chiến dịch, mã duy nhất). Giảm giá
-- áp ở CẤP ĐƠN qua bảng order_adjustments (đơn hiện chỉ có giảm giá theo dòng). recompute của
-- billing sẽ trừ tổng adjustments khỏi tổng dòng. order_adjustments dùng chung cho cả đổi điểm
-- (Nhóm A #2, kind='points').

CREATE SEQUENCE voucher_code_seq START 1;

CREATE TABLE vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE DEFAULT ('VC-' || lpad(nextval('voucher_code_seq')::text, 6, '0')),
  campaign text,                                   -- nhãn chiến dịch (gom nhóm mã)
  discount_type text NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
  percent int CHECK (percent BETWEEN 1 AND 100),   -- khi type=percent
  amount_vnd bigint CHECK (amount_vnd >= 0),        -- khi type=fixed
  max_discount_vnd bigint CHECK (max_discount_vnd >= 0),  -- trần giảm cho percent
  min_order_vnd bigint NOT NULL DEFAULT 0 CHECK (min_order_vnd >= 0),
  valid_from date,
  valid_to date,
  usage_limit int CHECK (usage_limit > 0),         -- tổng số lượt phát hành (null = không giới hạn)
  used_count int NOT NULL DEFAULT 0,
  per_patient_limit int CHECK (per_patient_limit > 0),
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT voucher_value_ck CHECK (
    (discount_type = 'percent' AND percent IS NOT NULL) OR
    (discount_type = 'fixed' AND amount_vnd IS NOT NULL)
  )
);
CREATE INDEX vouchers_active_idx ON vouchers(active) WHERE active;

CREATE TABLE order_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('voucher', 'points')),
  ref_id uuid,                                     -- vouchers.id (null với points)
  code text,                                       -- mã voucher / nhãn
  amount_vnd bigint NOT NULL CHECK (amount_vnd >= 0),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_adjustments_order_idx ON order_adjustments(order_id);
CREATE INDEX order_adjustments_voucher_idx ON order_adjustments(ref_id) WHERE kind = 'voucher';

-- ── Quyền ── (áp voucher vào đơn = billing:manage; voucher:* là quản lý danh mục voucher)
INSERT INTO permissions (code, description) VALUES
  ('voucher:read',   'Xem danh mục voucher'),
  ('voucher:manage', 'Tạo/sửa voucher')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('admin','receptionist') AND p.code IN ('voucher:read','voucher:manage');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('sales','customer_care','auditor') AND p.code = 'voucher:read';

-- Down Migration

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('voucher:read','voucher:manage'));
DELETE FROM permissions WHERE code IN ('voucher:read','voucher:manage');
DROP TABLE IF EXISTS order_adjustments;
DROP TABLE IF EXISTS vouchers;
DROP SEQUENCE IF EXISTS voucher_code_seq;
