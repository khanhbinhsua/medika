-- Up Migration

-- Nơi cấu hình Zalo OA ngay trong app (giống Cổng SMS). Trước đây Zalo OA chỉ cấu hình qua biến
-- môi trường (ZALO_OA_ACCESS_TOKEN…); thêm bảng cho admin bật/nhập access token + endpoint +
-- webhook secret và gửi thử. Access token KHÔNG lưu thô — mã hoá bằng DEK (bọc KEK) như khoá SMS.
-- Khi bật, provider Zalo OA (hộp thư) dùng cấu hình này; không bật thì vẫn fallback về env.

CREATE TABLE zalo_oa_settings (
  id               text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  enabled          boolean NOT NULL DEFAULT false,
  send_endpoint    text,
  access_token_enc bytea,
  dek_wrapped      bytea,
  kek_reference    text,
  webhook_secret   text,
  updated_by       uuid REFERENCES users(id),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
INSERT INTO zalo_oa_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING;

-- Dùng lại quyền zalo:read/manage sẵn có — không thêm quyền mới.

-- Down Migration

DROP TABLE IF EXISTS zalo_oa_settings;
