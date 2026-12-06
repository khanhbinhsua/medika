-- Up Migration

-- #13 — Kho đa kho + chuyển kho + phiếu yêu cầu mua + ký duyệt (VTTech). Mở rộng module kho
-- từ "một kho dùng chung" sang nhiều kho: mỗi dòng xuất/nhập gắn warehouse_id. Tồn giờ tính
-- theo (vật tư, kho). Chuyển kho = 2 dòng (transfer_out ở kho nguồn, transfer_in ở kho đích)
-- cùng transfer_id. Phiếu yêu cầu mua có luồng duyệt: pending → approved/rejected → received
-- (nhận hàng sinh dòng nhập vào kho). Quyền tái dùng inventory:read / inventory:manage.

CREATE SEQUENCE warehouse_code_seq START 1;
CREATE TABLE warehouses (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text NOT NULL UNIQUE DEFAULT ('K-' || lpad(nextval('warehouse_code_seq')::text, 2, '0')),
  name       text NOT NULL,
  branch_id  uuid REFERENCES branches(id) ON DELETE SET NULL,
  is_default boolean NOT NULL DEFAULT false,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Chỉ một kho mặc định.
CREATE UNIQUE INDEX warehouses_default_idx ON warehouses(is_default) WHERE is_default;
INSERT INTO warehouses (name, is_default) VALUES ('Kho tổng', true);

-- Gắn kho cho mọi dòng kho; backfill dữ liệu cũ về kho mặc định.
ALTER TABLE inventory_movements ADD COLUMN warehouse_id uuid REFERENCES warehouses(id);
UPDATE inventory_movements SET warehouse_id = (SELECT id FROM warehouses WHERE is_default LIMIT 1);
ALTER TABLE inventory_movements ALTER COLUMN warehouse_id SET NOT NULL;
ALTER TABLE inventory_movements ADD COLUMN transfer_id uuid;  -- gom 2 dòng của một lần chuyển kho

-- Mở rộng loại giao dịch + ràng buộc hướng cho chuyển kho.
ALTER TABLE inventory_movements DROP CONSTRAINT inventory_movements_kind_check;
ALTER TABLE inventory_movements ADD CONSTRAINT inventory_movements_kind_check
  CHECK (kind IN ('receipt', 'issue', 'adjust', 'transfer_in', 'transfer_out'));
ALTER TABLE inventory_movements DROP CONSTRAINT inventory_movement_dir_ck;
ALTER TABLE inventory_movements ADD CONSTRAINT inventory_movement_dir_ck CHECK (
  (kind = 'receipt'      AND qty > 0) OR
  (kind = 'issue'        AND qty < 0) OR
  (kind = 'adjust') OR
  (kind = 'transfer_in'  AND qty > 0) OR
  (kind = 'transfer_out' AND qty < 0)
);
CREATE INDEX inventory_movements_wh_idx ON inventory_movements(warehouse_id, item_id);

-- Phiếu yêu cầu mua + duyệt.
CREATE SEQUENCE purchase_request_code_seq START 1;
CREATE TABLE purchase_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          text NOT NULL UNIQUE DEFAULT ('PO-' || lpad(nextval('purchase_request_code_seq')::text, 6, '0')),
  warehouse_id  uuid NOT NULL REFERENCES warehouses(id),
  status        text NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'approved', 'rejected', 'received', 'cancelled')),
  note          text,
  requested_by  uuid NOT NULL REFERENCES users(id),
  approved_by   uuid REFERENCES users(id),
  approved_at   timestamptz,
  received_at   timestamptz,
  reject_reason text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_requests_status_idx ON purchase_requests(status, created_at DESC);

CREATE TABLE purchase_request_lines (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id        uuid NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
  item_id           uuid NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  qty               int NOT NULL CHECK (qty > 0),
  est_unit_cost_vnd bigint CHECK (est_unit_cost_vnd >= 0)
);
CREATE INDEX purchase_request_lines_req_idx ON purchase_request_lines(request_id);

-- Down Migration

DROP TABLE IF EXISTS purchase_request_lines;
DROP TABLE IF EXISTS purchase_requests;
DROP SEQUENCE IF EXISTS purchase_request_code_seq;

DROP INDEX IF EXISTS inventory_movements_wh_idx;
ALTER TABLE inventory_movements DROP CONSTRAINT inventory_movement_dir_ck;
ALTER TABLE inventory_movements ADD CONSTRAINT inventory_movement_dir_ck CHECK (
  (kind = 'receipt' AND qty > 0) OR (kind = 'issue' AND qty < 0) OR (kind = 'adjust')
);
ALTER TABLE inventory_movements DROP CONSTRAINT inventory_movements_kind_check;
ALTER TABLE inventory_movements ADD CONSTRAINT inventory_movements_kind_check
  CHECK (kind IN ('receipt', 'issue', 'adjust'));
ALTER TABLE inventory_movements DROP COLUMN IF EXISTS transfer_id;
ALTER TABLE inventory_movements DROP COLUMN IF EXISTS warehouse_id;

DROP TABLE IF EXISTS warehouses;
DROP SEQUENCE IF EXISTS warehouse_code_seq;
