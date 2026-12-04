-- Up Migration

-- Nhóm C #1 — Hoa hồng nhân viên. VTTech: hoa hồng theo doanh thu nhân viên phụ trách. Cách tính
-- đã chốt: gán 'nhân viên phụ trách' vào đơn; khi đơn thu đủ → hoa hồng = % × doanh thu ròng của
-- đơn, mức % cấu hình theo từng nhân viên (commission_rates). Ghi vào sổ commission_entries để
-- đối soát/chi. Bảng entries dùng chung cho cả thưởng người giới thiệu (Nhóm C #2, kind='referral').

ALTER TABLE orders ADD COLUMN staff_id uuid REFERENCES users(id);  -- nhân viên phụ trách (hoa hồng)

-- Mức hoa hồng theo nhân viên (không có dòng = 0%).
CREATE TABLE commission_rates (
  user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  rate_pct   numeric(5,2) NOT NULL DEFAULT 0 CHECK (rate_pct >= 0 AND rate_pct <= 100),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Sổ hoa hồng (một dòng mỗi lần phát sinh). kind='sale' = hoa hồng bán hàng cho nhân viên;
-- kind='referral' = thưởng cho CTV giới thiệu (Nhóm C #2). earner_referrer_id trỏ tới referrers
-- (bảng tạo ở C #2) — để plaintext uuid, chưa ràng buộc FK ở bước này.
CREATE TABLE commission_entries (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind               text NOT NULL CHECK (kind IN ('sale', 'referral')),
  order_id           uuid REFERENCES orders(id) ON DELETE SET NULL,
  patient_id         uuid REFERENCES patients(id) ON DELETE SET NULL,
  earner_user_id     uuid REFERENCES users(id),      -- người nhận (kind='sale')
  earner_referrer_id uuid,                            -- CTV nhận (kind='referral', FK thêm ở C #2)
  base_vnd           bigint NOT NULL CHECK (base_vnd >= 0),
  rate_pct           numeric(5,2) NOT NULL,
  amount_vnd         bigint NOT NULL CHECK (amount_vnd >= 0),
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
  note               text,
  created_by         uuid REFERENCES users(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  paid_at            timestamptz
);
CREATE INDEX commission_entries_user_idx ON commission_entries(earner_user_id) WHERE earner_user_id IS NOT NULL;
CREATE INDEX commission_entries_referrer_idx ON commission_entries(earner_referrer_id) WHERE earner_referrer_id IS NOT NULL;
CREATE INDEX commission_entries_created_idx ON commission_entries(created_at);

-- ── Quyền ── (gán nhân viên phụ trách vào đơn = billing:manage)
INSERT INTO permissions (code, description) VALUES
  ('commission:read',   'Xem mức hoa hồng, sổ hoa hồng, báo cáo'),
  ('commission:manage', 'Cấu hình mức hoa hồng, đánh dấu đã chi, CTV / người giới thiệu')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('admin','receptionist') AND p.code IN ('commission:read','commission:manage');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('sales','auditor') AND p.code = 'commission:read';

-- Down Migration

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('commission:read','commission:manage'));
DELETE FROM permissions WHERE code IN ('commission:read','commission:manage');
DROP TABLE IF EXISTS commission_entries;
DROP TABLE IF EXISTS commission_rates;
ALTER TABLE orders DROP COLUMN IF EXISTS staff_id;
