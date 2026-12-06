-- Up Migration

-- Nối AI thật cho chatbot: khi bật ai_enabled và không khớp FAQ, bot gọi Claude API để trả lời.
-- Thêm ai_system_prompt để admin tuỳ biến "tính cách"/hướng dẫn cho bot. Khoá API KHÔNG lưu ở
-- DB — đặt ở env ANTHROPIC_API_KEY (bảo mật, không trả về client). Dùng lại quyền chatbot:* sẵn có.

ALTER TABLE chatbot_settings ADD COLUMN ai_system_prompt text;

-- Down Migration

ALTER TABLE chatbot_settings DROP COLUMN IF EXISTS ai_system_prompt;
