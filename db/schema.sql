-- ============================================================
-- Business Finance OS — Database Schema (SQLite / PostgreSQL-ready)
-- ============================================================
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  type          TEXT NOT NULL DEFAULT 'BUSINESS', -- BUSINESS | PROFESSIONAL
  title         TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS organizations (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  legal_name     TEXT,
  gstin          TEXT,
  pan            TEXT,
  address        TEXT,
  state_code     TEXT NOT NULL DEFAULT '27',
  state_name     TEXT NOT NULL DEFAULT 'Maharashtra',
  email          TEXT,
  phone          TEXT,
  website        TEXT,
  bank_name      TEXT,
  bank_account   TEXT,
  bank_ifsc      TEXT,
  invoice_prefix TEXT NOT NULL DEFAULT 'INV',
  fy_start_month INTEGER NOT NULL DEFAULT 4, -- Indian FY starts April
  currency       TEXT NOT NULL DEFAULT 'INR',
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS memberships (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role       TEXT NOT NULL, -- OWNER | MANAGER | STAFF | ACCOUNTANT
  status     TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, org_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id         TEXT PRIMARY KEY,
  org_id     TEXT NOT NULL,
  user_id    TEXT,
  user_name  TEXT,
  action     TEXT NOT NULL,
  entity     TEXT,
  entity_id  TEXT,
  details    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_org ON audit_logs(org_id, created_at DESC);

-- ---------- Parties ----------
CREATE TABLE IF NOT EXISTS customers (
  id         TEXT PRIMARY KEY,
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  gstin      TEXT,
  pan        TEXT,
  state_code TEXT NOT NULL DEFAULT '27',
  state_name TEXT NOT NULL DEFAULT 'Maharashtra',
  address    TEXT,
  email      TEXT,
  phone      TEXT,
  contact    TEXT,
  credit_days INTEGER NOT NULL DEFAULT 30,
  opening_balance REAL NOT NULL DEFAULT 0,
  notes      TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_customers_org ON customers(org_id);

CREATE TABLE IF NOT EXISTS suppliers (
  id         TEXT PRIMARY KEY,
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  gstin      TEXT,
  pan        TEXT,
  state_code TEXT NOT NULL DEFAULT '27',
  state_name TEXT NOT NULL DEFAULT 'Maharashtra',
  address    TEXT,
  email      TEXT,
  phone      TEXT,
  contact    TEXT,
  credit_days INTEGER NOT NULL DEFAULT 30,
  opening_balance REAL NOT NULL DEFAULT 0,
  notes      TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_suppliers_org ON suppliers(org_id);

-- ---------- Catalogue & Inventory ----------
CREATE TABLE IF NOT EXISTS products (
  id             TEXT PRIMARY KEY,
  org_id         TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sku            TEXT NOT NULL,
  name           TEXT NOT NULL,
  description    TEXT,
  hsn_code       TEXT,
  unit           TEXT NOT NULL DEFAULT 'PCS',
  gst_rate       REAL NOT NULL DEFAULT 18,
  sale_price     REAL NOT NULL DEFAULT 0,
  purchase_price REAL NOT NULL DEFAULT 0,
  opening_stock  REAL NOT NULL DEFAULT 0,
  reorder_level  REAL NOT NULL DEFAULT 0,
  image_url      TEXT,
  status         TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (org_id, sku)
);
CREATE INDEX IF NOT EXISTS idx_products_org ON products(org_id);

CREATE TABLE IF NOT EXISTS warehouses (
  id       TEXT PRIMARY KEY,
  org_id   TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  location TEXT,
  is_default INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS inventory_levels (
  id            TEXT PRIMARY KEY,
  org_id        TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  product_id    TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  warehouse_id  TEXT NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  qty           REAL NOT NULL DEFAULT 0,
  UNIQUE (product_id, warehouse_id)
);

CREATE TABLE IF NOT EXISTS stock_moves (
  id           TEXT PRIMARY KEY,
  org_id       TEXT NOT NULL,
  product_id   TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  warehouse_id TEXT REFERENCES warehouses(id) ON DELETE SET NULL,
  delta        REAL NOT NULL,
  reason       TEXT NOT NULL, -- OPENING | PURCHASE | SALE | ADJUSTMENT | RETURN
  ref_type     TEXT,
  ref_id       TEXT,
  note         TEXT,
  created_by   TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------- Sales ----------
CREATE TABLE IF NOT EXISTS invoices (
  id             TEXT PRIMARY KEY,
  org_id         TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  number         TEXT NOT NULL,
  customer_id    TEXT REFERENCES customers(id) ON DELETE SET NULL,
  customer_name  TEXT NOT NULL, -- snapshot
  customer_gstin TEXT,
  issue_date     TEXT NOT NULL,
  due_date       TEXT,
  pos_state_code TEXT,
  pos_state_name TEXT,
  reverse_charge  INTEGER NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'DRAFT', -- DRAFT | SENT | PAID | CANCELLED
  subtotal       REAL NOT NULL DEFAULT 0,
  discount_total REAL NOT NULL DEFAULT 0,
  tax_total      REAL NOT NULL DEFAULT 0,
  round_off      REAL NOT NULL DEFAULT 0,
  total          REAL NOT NULL DEFAULT 0,
  amount_paid    REAL NOT NULL DEFAULT 0,
  notes          TEXT,
  terms          TEXT,
  created_by     TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (org_id, number)
);
CREATE INDEX IF NOT EXISTS idx_invoices_org ON invoices(org_id, issue_date DESC);

CREATE TABLE IF NOT EXISTS invoice_items (
  id          TEXT PRIMARY KEY,
  invoice_id  TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  product_id  TEXT REFERENCES products(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  hsn_code    TEXT,
  unit        TEXT NOT NULL DEFAULT 'PCS',
  qty         REAL NOT NULL,
  unit_price  REAL NOT NULL,
  discount_pct REAL NOT NULL DEFAULT 0,
  gst_rate    REAL NOT NULL DEFAULT 0,
  line_net    REAL NOT NULL DEFAULT 0,
  tax_amount  REAL NOT NULL DEFAULT 0,
  line_total  REAL NOT NULL DEFAULT 0,
  sort        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  direction   TEXT NOT NULL, -- IN | OUT
  party_type  TEXT NOT NULL, -- CUSTOMER | SUPPLIER | OTHER
  party_id    TEXT,
  party_name  TEXT NOT NULL,
  invoice_id  TEXT REFERENCES invoices(id) ON DELETE SET NULL,
  purchase_id TEXT,
  amount      REAL NOT NULL,
  mode        TEXT NOT NULL DEFAULT 'BANK', -- CASH | BANK | UPI | CHEQUE | CARD
  ref_no      TEXT,
  paid_date   TEXT NOT NULL,
  notes       TEXT,
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_payments_org ON payments(org_id, paid_date DESC);

-- ---------- Purchases ----------
CREATE TABLE IF NOT EXISTS purchases (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  number          TEXT NOT NULL,
  supplier_id     TEXT REFERENCES suppliers(id) ON DELETE SET NULL,
  supplier_name   TEXT NOT NULL,
  supplier_gstin  TEXT,
  invoice_date    TEXT NOT NULL,
  due_date        TEXT,
  status          TEXT NOT NULL DEFAULT 'RECEIVED', -- RECEIVED | PAID | CANCELLED
  source          TEXT NOT NULL DEFAULT 'MANUAL',  -- MANUAL | OCR
  ocr_confidence  REAL,
  subtotal        REAL NOT NULL DEFAULT 0,
  tax_total       REAL NOT NULL DEFAULT 0,
  round_off       REAL NOT NULL DEFAULT 0,
  total           REAL NOT NULL DEFAULT 0,
  amount_paid     REAL NOT NULL DEFAULT 0,
  notes           TEXT,
  raw_text        TEXT,
  created_by      TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (org_id, number)
);
CREATE INDEX IF NOT EXISTS idx_purchases_org ON purchases(org_id, invoice_date DESC);

CREATE TABLE IF NOT EXISTS purchase_items (
  id          TEXT PRIMARY KEY,
  purchase_id TEXT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id  TEXT REFERENCES products(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  hsn_code    TEXT,
  unit        TEXT NOT NULL DEFAULT 'PCS',
  qty         REAL NOT NULL,
  unit_price  REAL NOT NULL,
  gst_rate    REAL NOT NULL DEFAULT 0,
  line_net    REAL NOT NULL DEFAULT 0,
  tax_amount  REAL NOT NULL DEFAULT 0,
  line_total  REAL NOT NULL DEFAULT 0,
  sort        INTEGER NOT NULL DEFAULT 0
);

-- ---------- Accounting (double entry) ----------
CREATE TABLE IF NOT EXISTS accounts (
  id        TEXT PRIMARY KEY,
  org_id    TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code      TEXT NOT NULL,
  name      TEXT NOT NULL,
  type      TEXT NOT NULL, -- ASSET | LIABILITY | EQUITY | INCOME | EXPENSE
  subtype   TEXT NOT NULL DEFAULT 'OTHER',
  is_system INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (org_id, code)
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id         TEXT PRIMARY KEY,
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entry_date TEXT NOT NULL,
  memo       TEXT NOT NULL,
  ref_type   TEXT, -- INVOICE | PAYMENT | PURCHASE | MANUAL | REVERSAL
  ref_id     TEXT,
  posted_by  TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_journal_org ON journal_entries(org_id, entry_date DESC);

CREATE TABLE IF NOT EXISTS journal_lines (
  id         TEXT PRIMARY KEY,
  entry_id   TEXT NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  debit      REAL NOT NULL DEFAULT 0,
  credit     REAL NOT NULL DEFAULT 0,
  party_type TEXT,
  party_id   TEXT
);
CREATE INDEX IF NOT EXISTS idx_jlines_entry ON journal_lines(entry_id);

-- ---------- GST ----------
CREATE TABLE IF NOT EXISTS gstr2b_records (
  id             TEXT PRIMARY KEY,
  org_id         TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  period         TEXT NOT NULL, -- YYYY-MM
  supplier_gstin TEXT NOT NULL,
  supplier_name  TEXT,
  invoice_no     TEXT NOT NULL,
  invoice_date   TEXT NOT NULL,
  taxable_value  REAL NOT NULL,
  cgst           REAL NOT NULL DEFAULT 0,
  sgst           REAL NOT NULL DEFAULT 0,
  igst           REAL NOT NULL DEFAULT 0,
  total_tax      REAL NOT NULL DEFAULT 0,
  source         TEXT NOT NULL DEFAULT 'GSTR2B'
);

CREATE TABLE IF NOT EXISTS gst_filings (
  id         TEXT PRIMARY KEY,
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  period     TEXT NOT NULL, -- YYYY-MM
  kind       TEXT NOT NULL, -- GSTR1 | GSTR3B
  status     TEXT NOT NULL DEFAULT 'DRAFT', -- DRAFT | READY | FILED
  summary    TEXT, -- JSON snapshot
  filed_at   TEXT,
  filed_by   TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (org_id, period, kind)
);

-- ---------- Professional Services Console ----------
CREATE TABLE IF NOT EXISTS tasks (
  id           TEXT PRIMARY KEY,
  org_id       TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  description  TEXT,
  kind         TEXT NOT NULL DEFAULT 'OTHER', -- GST_FILING | ITC_RECON | BOOKKEEPING | COMPLIANCE | ADVISORY | OTHER
  priority     TEXT NOT NULL DEFAULT 'MEDIUM', -- LOW | MEDIUM | HIGH | URGENT
  status       TEXT NOT NULL DEFAULT 'OPEN',   -- OPEN | IN_PROGRESS | BLOCKED | DONE
  due_date     TEXT,
  client_contact TEXT,
  assigned_to  TEXT,
  created_by   TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tasks_org ON tasks(org_id, status);

-- ============ Expenses (business spend → double-entry) ============
CREATE TABLE IF NOT EXISTS expenses (
  id               TEXT PRIMARY KEY,
  org_id           TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  spent_date       TEXT NOT NULL,
  category_code    TEXT NOT NULL,          -- chart-of-accounts code 5100..5900
  category_name    TEXT NOT NULL,
  amount           REAL NOT NULL,
  mode             TEXT NOT NULL DEFAULT 'CASH',  -- CASH | BANK | UPI
  payee            TEXT,
  note             TEXT,
  journal_entry_id TEXT,
  status           TEXT NOT NULL DEFAULT 'POSTED', -- POSTED | REVERSED
  created_by       TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expenses_org ON expenses(org_id, spent_date DESC);

-- ============ In-app notifications ============
CREATE TABLE IF NOT EXISTS notifications (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id     TEXT,                    -- NULL = every member of the org
  type        TEXT NOT NULL,           -- PAYMENT_RECEIVED | LOW_STOCK | OVERDUE | GST_DUE | SYSTEM
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  link        TEXT,
  dedupe_key  TEXT,                    -- e.g. overdue:2026-12-07 — one per org per key
  read_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_notifications_org ON notifications(org_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications(org_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

-- ============ Usage counters for plan entitlements ============
CREATE TABLE IF NOT EXISTS ocr_usage (
  org_id TEXT NOT NULL,
  period TEXT NOT NULL,                -- YYYY-MM
  count  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, period)
);

CREATE TABLE IF NOT EXISTS counters (
  org_id TEXT NOT NULL,
  kind   TEXT NOT NULL, -- INVOICE | PURCHASE | JOURNAL
  value  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, kind)
);
