-- Up Migration

-- #24 — Ký trên màn hình phiếu đồng ý (chữ ký tay). Chữ ký là dữ liệu cá nhân nhạy cảm
-- theo PDPL/TT13 → lưu ảnh PNG mã hoá field-level bằng DEK của bệnh nhân (như các trường
-- PHI khác). `signed_at` ghi thời điểm ký. Không thêm quyền mới — ghi nhận đồng ý vẫn dùng
-- `patient:write`, xem chữ ký dùng `patient:read` + ghi phi_access_logs.

ALTER TABLE patient_consents
  ADD COLUMN signature_enc bytea,
  ADD COLUMN signed_at timestamptz;

-- Down Migration

ALTER TABLE patient_consents DROP COLUMN IF EXISTS signed_at;
ALTER TABLE patient_consents DROP COLUMN IF EXISTS signature_enc;
