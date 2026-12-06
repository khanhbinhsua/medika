-- Up Migration

-- #12 — Hoa hồng linh hoạt (VTTech: ngoài % doanh thu còn tính theo số ca, doanh thu ngày đầu).
-- Thêm cách tính cho từng nhân viên: 'revenue' (% doanh thu ròng — như cũ), 'per_case' (số tiền
-- cố định mỗi đơn thu đủ), 'revenue_first' (% nhưng chỉ tính ĐƠN ĐẦU TIÊN của khách — doanh thu
-- ngày đầu). Tỉ lệ chốt là chỉ số báo cáo (đơn đã thu / đơn phụ trách), không phải cách chi.

ALTER TABLE commission_rates
  ADD COLUMN method       text NOT NULL DEFAULT 'revenue' CHECK (method IN ('revenue', 'per_case', 'revenue_first')),
  ADD COLUMN per_case_vnd bigint NOT NULL DEFAULT 0 CHECK (per_case_vnd >= 0);

-- Down Migration

ALTER TABLE commission_rates DROP COLUMN IF EXISTS per_case_vnd;
ALTER TABLE commission_rates DROP COLUMN IF EXISTS method;
