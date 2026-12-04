-- Up Migration

-- Nhóm D #2 — Hộp thư Zalo OA (Official Account): chat 2 chiều với khách. Khác ZNS (thông báo
-- template một chiều). Khung + provider seam: tin ra gửi qua provider (mock dev / API Zalo OA
-- thật khi ZALO_OA_PROVIDER=oa), tin vào qua webhook /api/zalo/webhook. Nội dung chat lưu
-- plaintext để hiển thị hộp thư (dữ liệu vận hành do khách chủ động gửi), không mã hoá như PHI.

CREATE TABLE zalo_conversations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  oa_user_id      text NOT NULL UNIQUE,          -- id người dùng do Zalo OA cấp
  display_name    text,
  patient_id      uuid REFERENCES patients(id) ON DELETE SET NULL,  -- liên kết hồ sơ (nếu nhận ra)
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  unread          int NOT NULL DEFAULT 0,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX zalo_conversations_recent_idx ON zalo_conversations(last_message_at DESC);

CREATE TABLE zalo_messages (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id     uuid NOT NULL REFERENCES zalo_conversations(id) ON DELETE CASCADE,
  direction           text NOT NULL CHECK (direction IN ('in', 'out')),
  content             text NOT NULL,
  provider_message_id text,
  sent_by             uuid REFERENCES users(id) ON DELETE SET NULL,  -- nhân viên trả lời (tin ra)
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX zalo_messages_conv_idx ON zalo_messages(conversation_id, created_at);

-- ── Quyền ──
INSERT INTO permissions (code, description) VALUES
  ('zalo:read',   'Xem hộp thư Zalo OA'),
  ('zalo:manage', 'Trả lời / liên kết hội thoại Zalo OA')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('admin','receptionist','customer_care') AND p.code IN ('zalo:read','zalo:manage');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('sales','auditor') AND p.code = 'zalo:read';

-- Down Migration

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('zalo:read','zalo:manage'));
DELETE FROM permissions WHERE code IN ('zalo:read','zalo:manage');
DROP TABLE IF EXISTS zalo_messages;
DROP TABLE IF EXISTS zalo_conversations;
