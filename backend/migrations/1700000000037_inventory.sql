-- Up Migration

-- Nhóm B — Kho vật tư (VTTech: quản lý vật tư/sản phẩm phòng khám). Phạm vi: kho DÙNG CHUNG
-- (một con số tồn mỗi vật tư, chưa tách theo chi nhánh), chỉ quản lý nhập/xuất NỘI BỘ (nhập kho,
-- xuất tiêu hao/hỏng, kiểm kê điều chỉnh) — KHÔNG bán lẻ qua Thu ngân. Tồn hiện tại = tổng qty
-- của inventory_movements (dương = vào kho, âm = ra kho).

CREATE SEQUENCE inventory_item_code_seq START 1;

CREATE TABLE inventory_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          text NOT NULL UNIQUE DEFAULT ('VT-' || lpad(nextval('inventory_item_code_seq')::text, 6, '0')),
  name          text NOT NULL,
  unit          text NOT NULL DEFAULT 'cái',                 -- đơn vị tính: cái/hộp/chai/ml...
  category      text,
  cost_vnd      bigint NOT NULL DEFAULT 0 CHECK (cost_vnd >= 0),      -- giá nhập tham khảo (lần nhập gần nhất)
  reorder_level int NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),    -- tồn tối thiểu để cảnh báo
  active        boolean NOT NULL DEFAULT true,
  created_by    uuid NOT NULL REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_items_active_idx ON inventory_items(active) WHERE active;

CREATE TABLE inventory_movements (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id       uuid NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('receipt', 'issue', 'adjust')),
  qty           int NOT NULL CHECK (qty <> 0),               -- dương = vào kho; âm = ra kho
  unit_cost_vnd bigint CHECK (unit_cost_vnd >= 0),           -- giá nhập (chỉ receipt)
  reason        text,                                        -- lý do xuất (tiêu hao/hỏng/trả NCC...)
  supplier      text,                                        -- nhà cung cấp (chỉ receipt)
  note          text,
  created_by    uuid NOT NULL REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_movement_dir_ck CHECK (
    (kind = 'receipt' AND qty > 0) OR
    (kind = 'issue'   AND qty < 0) OR
    (kind = 'adjust')
  )
);
CREATE INDEX inventory_movements_item_idx ON inventory_movements(item_id, created_at DESC);
CREATE INDEX inventory_movements_created_idx ON inventory_movements(created_at);

-- ── Quyền ──
INSERT INTO permissions (code, description) VALUES
  ('inventory:read',   'Xem kho vật tư, tồn, lịch sử'),
  ('inventory:manage', 'Thêm vật tư, nhập/xuất/kiểm kê kho')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('admin','receptionist') AND p.code IN ('inventory:read','inventory:manage');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('doctor','nurse','sales','auditor') AND p.code = 'inventory:read';

-- Down Migration

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('inventory:read','inventory:manage'));
DELETE FROM permissions WHERE code IN ('inventory:read','inventory:manage');
DROP TABLE IF EXISTS inventory_movements;
DROP TABLE IF EXISTS inventory_items;
DROP SEQUENCE IF EXISTS inventory_item_code_seq;
