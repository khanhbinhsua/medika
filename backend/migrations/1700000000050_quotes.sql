-- Up Migration

-- Báo giá liệu trình (B2C) — khách lẻ chi liệu trình giá trị cao: tư vấn → báo giá →
-- khách chốt → convert thẳng thành đơn ở Thu ngân. KHÁC gói khám B2B theo hợp đồng của
-- đối thủ (dành cho đa khoa): ở đây một báo giá gắn với MỘT bệnh nhân, nhiều dòng dịch vụ/gói.
-- Khi chốt, convert sinh một order 'unpaid' (dùng lại toàn bộ luồng thu tiền/gói/hoa hồng của
-- billing). Báo giá KHÔNG tự tính tiền sau convert — chỉ là chứng từ chào giá trước khi lên đơn.

CREATE SEQUENCE quote_code_seq START 1;

CREATE TABLE quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE DEFAULT ('BG-' || lpad(nextval('quote_code_seq')::text, 6, '0')),
  patient_id uuid NOT NULL REFERENCES patients(id),
  branch_id uuid REFERENCES branches(id),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'sent', 'accepted', 'rejected', 'converted')),
  valid_until date,                                -- hạn hiệu lực báo giá (null = không hạn)
  note text,
  total_vnd bigint NOT NULL DEFAULT 0 CHECK (total_vnd >= 0),
  converted_order_id uuid REFERENCES orders(id),   -- đơn sinh ra khi khách chốt
  staff_id uuid REFERENCES users(id),              -- nhân viên tư vấn (để tính hoa hồng khi lên đơn)
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quotes_patient_idx ON quotes(patient_id);
CREATE INDEX quotes_status_idx ON quotes(status);

CREATE TABLE quote_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id uuid NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('service', 'package', 'other')),
  ref_id uuid,                                     -- services.id / packages.id (null với 'other')
  name text NOT NULL,
  qty int NOT NULL DEFAULT 1 CHECK (qty > 0),
  unit_price_vnd bigint NOT NULL DEFAULT 0 CHECK (unit_price_vnd >= 0),
  discount_vnd bigint NOT NULL DEFAULT 0 CHECK (discount_vnd >= 0),
  amount_vnd bigint NOT NULL DEFAULT 0 CHECK (amount_vnd >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quote_lines_quote_idx ON quote_lines(quote_id);

-- ── Quyền ── (convert thành đơn vẫn nằm trong quote:manage; lên tiền/thu nằm ở billing)
INSERT INTO permissions (code, description) VALUES
  ('quote:read',   'Xem báo giá liệu trình'),
  ('quote:manage', 'Tạo/sửa/chuyển báo giá thành đơn')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('admin', 'receptionist', 'sales') AND p.code IN ('quote:read', 'quote:manage');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('customer_care', 'auditor') AND p.code = 'quote:read';

-- Down Migration

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('quote:read', 'quote:manage'));
DELETE FROM permissions WHERE code IN ('quote:read', 'quote:manage');
DROP TABLE IF EXISTS quote_lines;
DROP TABLE IF EXISTS quotes;
DROP SEQUENCE IF EXISTS quote_code_seq;
