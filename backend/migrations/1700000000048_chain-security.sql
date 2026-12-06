-- Up Migration

-- #15 — Quản lý chuỗi: giá dịch vụ theo chi nhánh + giới hạn IP (VTTech). Tiền = bigint VND.
-- Giá theo chi nhánh: bảng đè giá service_branch_prices (không có dòng = dùng giá gốc services).
-- Giới hạn IP: bật/tắt toàn hệ thống (security_settings) + danh sách IP/CIDR cho phép
-- (ip_allowlist). Khi bật, middleware xác thực nhân viên chặn IP ngoài danh sách; mặc định TẮT
-- và fail-open khi danh sách rỗng để tránh tự khóa. Quyền tái dùng branch:manage (quản trị chuỗi).

CREATE TABLE service_branch_prices (
  service_id uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  branch_id  uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  price_vnd  bigint NOT NULL CHECK (price_vnd >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (service_id, branch_id)
);

CREATE TABLE security_settings (
  id                     text PRIMARY KEY DEFAULT 'default',
  ip_restriction_enabled boolean NOT NULL DEFAULT false,
  updated_at             timestamptz NOT NULL DEFAULT now()
);
INSERT INTO security_settings (id) VALUES ('default') ON CONFLICT DO NOTHING;

CREATE TABLE ip_allowlist (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  value      text NOT NULL,            -- IPv4, IPv6 (so khớp đúng) hoặc CIDR IPv4 (vd 203.0.113.0/24)
  label      text,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Down Migration

DROP TABLE IF EXISTS ip_allowlist;
DROP TABLE IF EXISTS security_settings;
DROP TABLE IF EXISTS service_branch_prices;
