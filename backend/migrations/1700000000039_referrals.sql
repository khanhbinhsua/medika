-- Up Migration

-- Nhóm C #2 — Người giới thiệu. VTTech: khách/CTV giới thiệu khách → thưởng. Đã chốt: người giới
-- thiệu có thể là MỘT BỆNH NHÂN khác hoặc MỘT CTV ngoài (bảng referrers). Thưởng = % doanh thu đơn
-- ĐẦU TIÊN mà người được giới thiệu thanh toán đủ; nếu người GT là khách → cộng thẳng VÍ trả trước
-- (giao dịch bonus), nếu là CTV → ghi sổ commission_entries (kind='referral') để đối soát/chi.
-- Dùng lại quyền commission:read/manage. Tỉ lệ ở commission_settings.

CREATE TABLE commission_settings (
  id                 text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  referral_rate_pct  numeric(5,2) NOT NULL DEFAULT 5 CHECK (referral_rate_pct >= 0 AND referral_rate_pct <= 100),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
INSERT INTO commission_settings (id) VALUES ('default');

-- Cộng tác viên / người giới thiệu ngoài.
CREATE TABLE referrers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  phone      text,
  note       text,
  active     boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX referrers_active_idx ON referrers(active) WHERE active;

-- Gán người giới thiệu cho một bệnh nhân (mỗi khách tối đa 1 nguồn giới thiệu).
CREATE TABLE patient_referrals (
  patient_id          uuid PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE,
  referrer_kind       text NOT NULL CHECK (referrer_kind IN ('patient', 'external')),
  referrer_patient_id uuid REFERENCES patients(id) ON DELETE SET NULL,
  referrer_id         uuid REFERENCES referrers(id) ON DELETE SET NULL,
  rewarded_at         timestamptz,                 -- đã thưởng (đơn đầu tiên) hay chưa
  created_by          uuid NOT NULL REFERENCES users(id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT patient_referral_who_ck CHECK (
    (referrer_kind = 'patient'  AND referrer_patient_id IS NOT NULL AND referrer_id IS NULL) OR
    (referrer_kind = 'external' AND referrer_id IS NOT NULL AND referrer_patient_id IS NULL)
  ),
  CONSTRAINT patient_referral_not_self_ck CHECK (referrer_patient_id IS NULL OR referrer_patient_id <> patient_id)
);
CREATE INDEX patient_referrals_by_patient_ref_idx ON patient_referrals(referrer_patient_id) WHERE referrer_patient_id IS NOT NULL;
CREATE INDEX patient_referrals_by_referrer_idx ON patient_referrals(referrer_id) WHERE referrer_id IS NOT NULL;

-- Giờ referrers đã có → ràng buộc FK cho sổ hoa hồng (earner CTV).
ALTER TABLE commission_entries
  ADD CONSTRAINT commission_entries_referrer_fk FOREIGN KEY (earner_referrer_id) REFERENCES referrers(id) ON DELETE SET NULL;

-- Down Migration

ALTER TABLE commission_entries DROP CONSTRAINT IF EXISTS commission_entries_referrer_fk;
DROP TABLE IF EXISTS patient_referrals;
DROP TABLE IF EXISTS referrers;
DROP TABLE IF EXISTS commission_settings;
