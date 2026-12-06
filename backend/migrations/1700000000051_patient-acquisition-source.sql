-- Up Migration

-- Đo hiệu quả marketing theo NGUỒN (VTTech/MediCRM: tracking theo nguồn, theo chiến dịch).
-- Nguồn tiếp cận của bệnh nhân (khách tới từ đâu) + nhãn chiến dịch. KHÔNG phải PHI (không
-- mã hoá) nên báo cáo tổng hợp theo nguồn/chiến dịch không phải disclosure PHI. Khác với cột
-- source operational trên appointments/booking (walkin/online/phone) — đây là nguồn MARKETING.

ALTER TABLE patients ADD COLUMN source text NOT NULL DEFAULT 'unknown';
ALTER TABLE patients ADD COLUMN campaign text;
CREATE INDEX patients_source_idx ON patients(source) WHERE deleted_at IS NULL;

-- Down Migration

DROP INDEX IF EXISTS patients_source_idx;
ALTER TABLE patients DROP COLUMN IF EXISTS campaign;
ALTER TABLE patients DROP COLUMN IF EXISTS source;
