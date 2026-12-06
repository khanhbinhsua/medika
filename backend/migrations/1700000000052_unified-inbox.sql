-- Up Migration

-- Hộp thư HỢP NHẤT đa kênh: Facebook Messenger + Tổng đài (cuộc gọi). Zalo OA đã có hộp thư
-- riêng (bảng zalo_*). Ở đây gom các kênh còn lại vào một mô hình chung inbox_threads/messages
-- với cột channel, để lễ tân/CSKH xử lý tin & cuộc gọi ở một nơi. Tin ra Facebook gửi qua
-- provider seam (mock dev / Graph API khi FB_PROVIDER=graph); tin vào + cuộc gọi vào qua webhook.
-- Nội dung hội thoại/cuộc gọi lưu plaintext (dữ liệu vận hành khách chủ động gửi), không mã hoá PHI.

CREATE TABLE inbox_threads (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel         text NOT NULL CHECK (channel IN ('facebook', 'call')),
  external_id     text NOT NULL,                 -- FB PSID (facebook) hoặc số điện thoại (call)
  display_name    text,
  patient_id      uuid REFERENCES patients(id) ON DELETE SET NULL,
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  unread          int NOT NULL DEFAULT 0,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel, external_id)
);
CREATE INDEX inbox_threads_recent_idx ON inbox_threads(channel, last_message_at DESC);

CREATE TABLE inbox_messages (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id           uuid NOT NULL REFERENCES inbox_threads(id) ON DELETE CASCADE,
  direction           text NOT NULL CHECK (direction IN ('in', 'out')),
  kind                text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'call', 'note')),
  content             text NOT NULL DEFAULT '',
  call_seconds        int CHECK (call_seconds >= 0),   -- thời lượng cuộc gọi (kind='call')
  recording_url       text,                            -- link ghi âm (kind='call')
  provider_message_id text,
  sent_by             uuid REFERENCES users(id) ON DELETE SET NULL,  -- nhân viên (tin ra / ghi chú / log gọi)
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inbox_messages_thread_idx ON inbox_messages(thread_id, created_at);

-- ── Quyền ── (giống hộp thư Zalo: lễ tân + CSKH xử lý; sales/auditor chỉ xem)
INSERT INTO permissions (code, description) VALUES
  ('inbox:read',   'Xem hộp thư đa kênh (Facebook, tổng đài)'),
  ('inbox:manage', 'Trả lời / ghi chú / log cuộc gọi / liên kết hội thoại')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('admin', 'receptionist', 'customer_care') AND p.code IN ('inbox:read', 'inbox:manage');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('sales', 'auditor') AND p.code = 'inbox:read';

-- Down Migration

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('inbox:read', 'inbox:manage'));
DELETE FROM permissions WHERE code IN ('inbox:read', 'inbox:manage');
DROP TABLE IF EXISTS inbox_messages;
DROP TABLE IF EXISTS inbox_threads;
