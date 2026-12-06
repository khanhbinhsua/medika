-- Up Migration

-- Cho phép nhập khoá AI (Claude API) ngay trong app thay vì chỉ env. Khoá mã hoá bằng DEK (bọc KEK)
-- như token Zalo/FB/SMS. Thứ tự dùng: khoá cấu hình trong app → env ANTHROPIC_API_KEY. Model cũng
-- cấu hình được trong app (ai_model), fallback env ANTHROPIC_MODEL. Dùng lại quyền chatbot:* sẵn có.

ALTER TABLE chatbot_settings ADD COLUMN ai_api_key_enc bytea;
ALTER TABLE chatbot_settings ADD COLUMN ai_dek_wrapped bytea;
ALTER TABLE chatbot_settings ADD COLUMN ai_kek_reference text;
ALTER TABLE chatbot_settings ADD COLUMN ai_model text;

-- Down Migration

ALTER TABLE chatbot_settings DROP COLUMN IF EXISTS ai_model;
ALTER TABLE chatbot_settings DROP COLUMN IF EXISTS ai_kek_reference;
ALTER TABLE chatbot_settings DROP COLUMN IF EXISTS ai_dek_wrapped;
ALTER TABLE chatbot_settings DROP COLUMN IF EXISTS ai_api_key_enc;
