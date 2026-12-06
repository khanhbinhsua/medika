-- Up Migration

-- #9 — Kế toán · Công nợ (VTTech: công nợ NCC + sổ quỹ + chốt sổ). TIỀN = bigint VND.
-- Gồm: nhà cung cấp (suppliers) + khoản phải trả NCC (supplier_invoices) + sổ quỹ tiền mặt
-- (cash_entries, thu/chi, số dư = Σ(in) − Σ(out)) + chốt sổ theo tháng (accounting_periods).
-- Trả tiền NCC luôn đi qua sổ quỹ (một dòng chi tiền mặt ref tới hoá đơn NCC) → thống nhất
-- dòng tiền. Chốt sổ 1 tháng chặn ghi/sửa dòng tiền có ngày thuộc tháng đã chốt.

CREATE SEQUENCE supplier_code_seq START 1;
CREATE TABLE suppliers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text NOT NULL UNIQUE DEFAULT ('NCC-' || lpad(nextval('supplier_code_seq')::text, 4, '0')),
  name       text NOT NULL,
  phone      text,
  note       text,
  active     boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX suppliers_active_idx ON suppliers(active) WHERE active;

CREATE SEQUENCE supplier_invoice_code_seq START 1;
CREATE TABLE supplier_invoices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE DEFAULT ('PT-' || lpad(nextval('supplier_invoice_code_seq')::text, 6, '0')),
  supplier_id  uuid NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  description  text NOT NULL,
  amount_vnd   bigint NOT NULL CHECK (amount_vnd > 0),
  paid_vnd     bigint NOT NULL DEFAULT 0 CHECK (paid_vnd >= 0),
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partial', 'paid', 'cancelled')),
  invoice_date date NOT NULL DEFAULT CURRENT_DATE,
  due_date     date,
  created_by   uuid NOT NULL REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX supplier_invoices_supplier_idx ON supplier_invoices(supplier_id, created_at DESC);
CREATE INDEX supplier_invoices_open_idx ON supplier_invoices(status) WHERE status IN ('open', 'partial');

CREATE TABLE cash_entries (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  direction  text NOT NULL CHECK (direction IN ('in', 'out')),
  amount_vnd bigint NOT NULL CHECK (amount_vnd > 0),
  category   text NOT NULL,                       -- thu khác / chi lương / chi vật tư / trả NCC ...
  note       text,
  ref_type   text,                                -- 'supplier_invoice' | 'order' | null (ghi tay)
  ref_id     uuid,
  entry_date date NOT NULL DEFAULT CURRENT_DATE,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cash_entries_date_idx ON cash_entries(entry_date);

CREATE TABLE accounting_periods (
  period    text PRIMARY KEY,                     -- 'YYYY-MM'
  closed_by uuid NOT NULL REFERENCES users(id),
  closed_at timestamptz NOT NULL DEFAULT now()
);

-- ── Quyền ──
INSERT INTO permissions (code, description) VALUES
  ('accounting:read',   'Xem sổ quỹ, công nợ nhà cung cấp'),
  ('accounting:manage', 'Ghi sổ quỹ, công nợ NCC, chốt sổ')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('admin','receptionist') AND p.code IN ('accounting:read','accounting:manage');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('auditor') AND p.code = 'accounting:read';

-- Down Migration

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('accounting:read','accounting:manage'));
DELETE FROM permissions WHERE code IN ('accounting:read','accounting:manage');
DROP TABLE IF EXISTS accounting_periods;
DROP TABLE IF EXISTS cash_entries;
DROP TABLE IF EXISTS supplier_invoices;
DROP SEQUENCE IF EXISTS supplier_invoice_code_seq;
DROP TABLE IF EXISTS suppliers;
DROP SEQUENCE IF EXISTS supplier_code_seq;
