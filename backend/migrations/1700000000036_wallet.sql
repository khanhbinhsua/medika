-- Up Migration

-- Nhóm A #3 — Ví trả trước (prepaid wallet). VTTech: khách nạp tiền trước, chi dần, có tiền
-- tặng khi nạp, chuyển số dư giữa khách, khóa ví. Số dư = tổng amount_vnd của wallet_transactions
-- (dương = nạp/tặng/chuyển vào; âm = chi/chuyển ra). Chi từ ví khi thu tiền đơn với phương thức
-- 'prepaid' (billing.takePayment gọi spendFromWallet). Nạp ví KHÔNG tính điểm tích lũy.

CREATE TABLE patient_wallets (
  patient_id uuid PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE,
  locked     boolean NOT NULL DEFAULT false,            -- khóa thì không nạp/chi/chuyển
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE wallet_transactions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  amount_vnd bigint NOT NULL,                            -- dương = vào ví; âm = ra khỏi ví
  kind       text NOT NULL CHECK (kind IN ('topup','bonus','spend','transfer_in','transfer_out','adjust')),
  order_id   uuid REFERENCES orders(id) ON DELETE SET NULL,
  note       text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_transactions_patient_idx ON wallet_transactions(patient_id);
CREATE INDEX wallet_transactions_order_idx ON wallet_transactions(order_id) WHERE order_id IS NOT NULL;

-- ── Quyền ── (chi từ ví khi thu đơn = billing:manage; wallet:* để nạp/chuyển/khóa + xem)
INSERT INTO permissions (code, description) VALUES
  ('wallet:read',   'Xem ví trả trước của khách'),
  ('wallet:manage', 'Nạp / chuyển / khóa ví')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('admin','receptionist') AND p.code IN ('wallet:read','wallet:manage');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('sales','customer_care','doctor','nurse','auditor') AND p.code = 'wallet:read';

-- Down Migration

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('wallet:read','wallet:manage'));
DELETE FROM permissions WHERE code IN ('wallet:read','wallet:manage');
DROP TABLE IF EXISTS wallet_transactions;
DROP TABLE IF EXISTS patient_wallets;
