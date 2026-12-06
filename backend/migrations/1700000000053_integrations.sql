-- Up Migration

-- Khung tích hợp OPT-IN với hệ thống ngoài (HIS/LIS/PACS/ERP). Bù khoảng trống so với MediCRM
-- nhưng để TẮT mặc định — chỉ bật cho khách nhắm phân khúc đa khoa/bệnh viện. Ở đây là KHUNG:
-- lưu cấu hình (endpoint + khoá mã hoá) + nhật ký đồng bộ + seam connector (mock). Connector thật
-- theo từng chuẩn (HL7/FHIR/DICOM…) nối sau mà không đổi khung. Khoá API mã hoá như sms_settings.

CREATE TABLE integration_settings (
  system        text PRIMARY KEY CHECK (system IN ('his', 'lis', 'pacs', 'erp')),
  enabled       boolean NOT NULL DEFAULT false,
  base_url      text,
  api_key_enc   bytea,
  dek_wrapped   bytea,
  kek_reference text,
  note          text,
  updated_by    uuid REFERENCES users(id),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
INSERT INTO integration_settings (system) VALUES ('his'), ('lis'), ('pacs'), ('erp')
ON CONFLICT (system) DO NOTHING;

CREATE TABLE integration_sync_log (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  system     text NOT NULL,
  direction  text NOT NULL CHECK (direction IN ('out', 'in', 'test')),
  event_type text NOT NULL,
  status     text NOT NULL CHECK (status IN ('success', 'failure', 'skipped')),
  message    text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX integration_sync_log_recent_idx ON integration_sync_log(system, created_at DESC);

-- ── Quyền ── (chỉ quản trị cấu hình tích hợp; auditor xem nhật ký)
INSERT INTO permissions (code, description) VALUES
  ('integration:read',   'Xem cấu hình & nhật ký tích hợp hệ thống ngoài'),
  ('integration:manage', 'Bật/tắt & cấu hình tích hợp hệ thống ngoài')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'admin' AND p.code IN ('integration:read', 'integration:manage');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'auditor' AND p.code = 'integration:read';

-- Down Migration

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('integration:read', 'integration:manage'));
DELETE FROM permissions WHERE code IN ('integration:read', 'integration:manage');
DROP TABLE IF EXISTS integration_sync_log;
DROP TABLE IF EXISTS integration_settings;
