-- Up Migration

-- Nơi cấu hình Facebook Messenger + Tổng đài trong app (giống Zalo OA / Cổng SMS). Trước đây chỉ
-- cấu hình qua env (FB_*, CALL_WEBHOOK_SECRET). Thêm bảng cho admin bật/nhập Page token + verify
-- token + webhook secret ngay trong app. Page token KHÔNG lưu thô — mã hoá bằng DEK (bọc KEK).
-- Khi bật, hộp thư đa kênh gửi FB qua cấu hình này; không bật thì fallback về env như cũ.

CREATE TABLE inbox_settings (
  id                  text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  fb_enabled          boolean NOT NULL DEFAULT false,
  fb_send_endpoint    text,
  fb_page_token_enc   bytea,
  fb_dek_wrapped      bytea,
  fb_kek_reference    text,
  fb_verify_token     text,
  fb_webhook_secret   text,
  call_webhook_secret text,
  updated_by          uuid REFERENCES users(id),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
INSERT INTO inbox_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING;

-- Dùng lại quyền inbox:read/manage sẵn có — không thêm quyền mới.

-- Down Migration

DROP TABLE IF EXISTS inbox_settings;
