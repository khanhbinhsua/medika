-- Up Migration

-- #2/#7 — Cổng SMS Brandname cấu hình runtime. Trước đây eSMS.vn chỉ cấu hình qua biến môi
-- trường; thêm bảng cho phép admin bật/cấu hình (brandname + ApiKey/SecretKey) ngay trong app
-- và gửi thử. Khoá bí mật KHÔNG lưu thô: mã hoá bằng DEK (bọc bởi KEK) như dữ liệu nhạy cảm khác.
-- Khi bật, kênh SMS của hệ thống thông báo/nhắc lịch dùng cấu hình này.

CREATE TABLE sms_settings (
  id             text PRIMARY KEY DEFAULT 'default',
  enabled        boolean NOT NULL DEFAULT false,
  provider       text NOT NULL DEFAULT 'esms' CHECK (provider IN ('esms')),
  brandname      text,
  api_key_enc    bytea,
  secret_key_enc bytea,
  dek_wrapped    bytea,
  kek_reference  text,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
INSERT INTO sms_settings (id) VALUES ('default') ON CONFLICT DO NOTHING;

-- Down Migration

DROP TABLE IF EXISTS sms_settings;
