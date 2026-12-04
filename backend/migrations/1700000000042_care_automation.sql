-- Up Migration

-- CSKH tự động (khác biệt so với đối thủ: marketing/CSKH tự động SÂU). Một "luật chăm sóc"
-- cấu hình 1 lần rồi chạy định kỳ: sinh nhật, nhắc tái khám, khách ngủ đông (win-back), hậu
-- điều trị. Dùng lại hạ tầng thông báo đa kênh (Zalo→SMS→Email) + template theo kind. KHÔNG
-- lặp PHI: chỉ trỏ patient_id; nội dung render lúc gửi rồi bỏ (không lưu). Chống gửi trùng
-- bằng cooldown_days (tra bảng care_automation_sends).

CREATE SEQUENCE care_rule_code_seq START 1;

CREATE TABLE care_automation_rules (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code            text NOT NULL UNIQUE DEFAULT ('CA-' || lpad(nextval('care_rule_code_seq')::text, 4, '0')),
  name            text NOT NULL,
  trigger         text NOT NULL CHECK (trigger IN ('birthday', 'recall', 'dormant', 'post_treatment')),
  -- Ý nghĩa offset_days theo trigger:
  --   birthday       : bỏ qua (gửi đúng ngày sinh)
  --   recall         : lần khám hoàn thành gần nhất cách đây >= offset_days (đến hẹn tái khám)
  --   dormant        : không có lịch hẹn nào trong offset_days gần đây (ngủ đông)
  --   post_treatment : phác đồ hoàn thành cách đây >= offset_days
  offset_days     int NOT NULL DEFAULT 90 CHECK (offset_days >= 0 AND offset_days <= 3650),
  -- Không gửi lại cùng luật cho cùng khách trong cooldown_days (sinh nhật ~330 = 1 lần/năm).
  cooldown_days   int NOT NULL DEFAULT 330 CHECK (cooldown_days >= 1 AND cooldown_days <= 3650),
  kind            text NOT NULL DEFAULT 'marketing' CHECK (kind IN ('marketing', 'treatment_next', 'custom')),
  message         text NOT NULL,
  segment_id      uuid REFERENCES customer_segments(id) ON DELETE SET NULL,  -- lọc thêm (tuỳ chọn)
  require_consent boolean NOT NULL DEFAULT true,     -- gate đồng ý nhận marketing
  enabled         boolean NOT NULL DEFAULT true,
  last_run_at     timestamptz,
  created_by      uuid NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX care_automation_rules_enabled_idx ON care_automation_rules(enabled) WHERE enabled;

CREATE TABLE care_automation_sends (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id         uuid NOT NULL REFERENCES care_automation_rules(id) ON DELETE CASCADE,
  patient_id      uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  notification_id uuid REFERENCES notifications(id) ON DELETE SET NULL,
  status          text NOT NULL CHECK (status IN ('sent', 'failed')),
  sent_at         timestamptz NOT NULL DEFAULT now()
);
-- Tra cooldown: lần gửi gần nhất của (rule, patient).
CREATE INDEX care_automation_sends_dedupe_idx ON care_automation_sends(rule_id, patient_id, sent_at DESC);

-- Quyền: tái dùng marketing:read / marketing:manage (CSKH tự động thuộc mảng marketing),
-- tránh phải seed quyền mới + đăng nhập lại.

-- Down Migration

DROP TABLE IF EXISTS care_automation_sends;
DROP TABLE IF EXISTS care_automation_rules;
DROP SEQUENCE IF EXISTS care_rule_code_seq;
