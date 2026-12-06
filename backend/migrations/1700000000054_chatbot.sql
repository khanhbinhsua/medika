-- Up Migration

-- Chatbot / trả lời tự động cho hộp thư (bù mảng chatbot của MediCRM). Bản này chạy theo KỊCH BẢN
-- (FAQ: từ khoá → câu trả lời) — không cần khoá LLM, dùng được ngay. Có cờ ai_enabled làm SEAM để
-- cắm AI sau. Bot gắn vào tin Facebook đến ở hộp thư đa kênh: khớp từ khoá thì tự gửi trả lời.

CREATE TABLE chatbot_settings (
  id              text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  enabled         boolean NOT NULL DEFAULT false,
  reply_unmatched boolean NOT NULL DEFAULT false,   -- không khớp FAQ thì có gửi câu mặc định không
  fallback_message text,
  ai_enabled      boolean NOT NULL DEFAULT false,    -- seam: bật AI khi có connector (hiện chưa dùng)
  updated_by      uuid REFERENCES users(id),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
INSERT INTO chatbot_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING;

CREATE TABLE chatbot_faqs (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label      text NOT NULL,                          -- tên câu hỏi (để quản lý)
  keywords   text NOT NULL,                          -- từ khoá, phân tách bằng dấu phẩy
  answer     text NOT NULL,
  active     boolean NOT NULL DEFAULT true,
  sort       int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chatbot_faqs_active_idx ON chatbot_faqs(active, sort);

-- ── Quyền ──
INSERT INTO permissions (code, description) VALUES
  ('chatbot:read',   'Xem cấu hình chatbot / FAQ tự trả lời'),
  ('chatbot:manage', 'Bật/tắt & sửa kịch bản chatbot')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('admin', 'customer_care') AND p.code IN ('chatbot:read', 'chatbot:manage');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'receptionist' AND p.code = 'chatbot:read';

-- Down Migration

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('chatbot:read', 'chatbot:manage'));
DELETE FROM permissions WHERE code IN ('chatbot:read', 'chatbot:manage');
DROP TABLE IF EXISTS chatbot_faqs;
DROP TABLE IF EXISTS chatbot_settings;
