-- ============================================================
-- REFOUNDIT CRM — initial schema (Cloudflare D1 / SQLite)
-- Apply:  npx wrangler d1 migrations apply refoundit-crm --local   (dev)
--         npx wrangler d1 migrations apply refoundit-crm --remote  (prod)
-- Conventions: ids are UUID text, timestamps ISO-8601 UTC text,
-- calendar dates 'YYYY-MM-DD' (Asia/Jerusalem), money in agorot (INTEGER).
-- ============================================================

-- ---------- configuration ----------

CREATE TABLE case_types (
  id          TEXT PRIMARY KEY,
  key         TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);

-- Case statuses are global and configurable (labels, order, closed flag).
-- `key` values used by automations are stable; labels can be renamed freely.
CREATE TABLE case_statuses (
  key        TEXT PRIMARY KEY,
  label      TEXT NOT NULL,
  tone       TEXT NOT NULL DEFAULT 'neutral',
  is_closed  INTEGER NOT NULL DEFAULT 0,
  active     INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE document_requirements (
  id           TEXT PRIMARY KEY,
  case_type_id TEXT NOT NULL REFERENCES case_types(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  category     TEXT NOT NULL DEFAULT 'other',
  required     INTEGER NOT NULL DEFAULT 1,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL
);
CREATE INDEX idx_doc_req_type ON document_requirements(case_type_id);

CREATE TABLE message_templates (
  id         TEXT PRIMARY KEY,
  channel    TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  category   TEXT NOT NULL DEFAULT 'general',
  name       TEXT NOT NULL,
  subject    TEXT NOT NULL DEFAULT '',
  body       TEXT NOT NULL,
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE automation_rules (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  trigger    TEXT NOT NULL,
  conditions TEXT NOT NULL DEFAULT '[]', -- JSON [{field, op, value}]
  actions    TEXT NOT NULL DEFAULT '[]', -- JSON [{type, ...}]
  active     INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- ---------- people ----------

CREATE TABLE leads (
  id                    TEXT PRIMARY KEY,
  full_name             TEXT NOT NULL,
  phone                 TEXT NOT NULL DEFAULT '',
  email                 TEXT NOT NULL DEFAULT '',
  source                TEXT NOT NULL DEFAULT 'other',
  status                TEXT NOT NULL DEFAULT 'new',
  interest              TEXT NOT NULL DEFAULT '',
  notes                 TEXT NOT NULL DEFAULT '',
  next_follow_up        TEXT,
  converted_customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  converted_at          TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);
CREATE INDEX idx_leads_status ON leads(status);
CREATE INDEX idx_leads_created ON leads(created_at);

CREATE TABLE customers (
  id            TEXT PRIMARY KEY,
  full_name     TEXT NOT NULL,
  id_last4      TEXT NOT NULL DEFAULT '', -- only the last 4 digits of the Israeli ID are stored
  phone         TEXT NOT NULL DEFAULT '',
  phone_norm    TEXT NOT NULL DEFAULT '', -- 9725XXXXXXXX, for duplicate detection + wa.me
  email         TEXT NOT NULL DEFAULT '',
  address       TEXT NOT NULL DEFAULT '',
  customer_type TEXT NOT NULL DEFAULT 'employee',
  source        TEXT NOT NULL DEFAULT 'other',
  status        TEXT NOT NULL DEFAULT 'active',
  tags          TEXT NOT NULL DEFAULT '[]', -- JSON string array
  notes         TEXT NOT NULL DEFAULT '',
  lead_id       TEXT REFERENCES leads(id) ON DELETE SET NULL,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX idx_customers_phone ON customers(phone_norm);
CREATE INDEX idx_customers_created ON customers(created_at);

-- ---------- work ----------

CREATE TABLE cases (
  id               TEXT PRIMARY KEY,
  customer_id      TEXT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  case_type_id     TEXT NOT NULL REFERENCES case_types(id) ON DELETE RESTRICT,
  tax_year         INTEGER,
  status           TEXT NOT NULL REFERENCES case_statuses(key),
  target_date      TEXT,
  notes            TEXT NOT NULL DEFAULT '',
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  closed_at        TEXT,
  status_changed_at TEXT NOT NULL,
  last_activity_at TEXT NOT NULL
);
CREATE INDEX idx_cases_customer ON cases(customer_id);
CREATE INDEX idx_cases_status ON cases(status);

CREATE TABLE tasks (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  customer_id  TEXT REFERENCES customers(id) ON DELETE CASCADE,
  case_id      TEXT REFERENCES cases(id) ON DELETE CASCADE,
  lead_id      TEXT REFERENCES leads(id) ON DELETE SET NULL,
  due_date     TEXT,
  priority     TEXT NOT NULL DEFAULT 'normal',
  status       TEXT NOT NULL DEFAULT 'open',
  source       TEXT NOT NULL DEFAULT 'manual',
  dedupe_key   TEXT UNIQUE, -- set by automations so the same task is never created twice
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX idx_tasks_status_due ON tasks(status, due_date);
CREATE INDEX idx_tasks_customer ON tasks(customer_id);
CREATE INDEX idx_tasks_case ON tasks(case_id);

CREATE TABLE crm_documents (
  id             TEXT PRIMARY KEY,
  customer_id    TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  case_id        TEXT REFERENCES cases(id) ON DELETE CASCADE,
  requirement_id TEXT REFERENCES document_requirements(id) ON DELETE SET NULL,
  name           TEXT NOT NULL,
  category       TEXT NOT NULL DEFAULT 'other',
  status         TEXT NOT NULL DEFAULT 'requested',
  required       INTEGER NOT NULL DEFAULT 0,
  r2_key         TEXT,          -- private R2 object, served only through the authenticated API
  file_name      TEXT,
  content_type   TEXT,
  size_bytes     INTEGER,
  review_note    TEXT NOT NULL DEFAULT '',
  uploaded_at    TEXT,
  reviewed_at    TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX idx_docs_case ON crm_documents(case_id);
CREATE INDEX idx_docs_customer ON crm_documents(customer_id);
CREATE INDEX idx_docs_status ON crm_documents(status);

-- ---------- money ----------

CREATE TABLE payment_requests (
  id              TEXT PRIMARY KEY,
  customer_id     TEXT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  case_id         TEXT REFERENCES cases(id) ON DELETE SET NULL,
  amount_agorot   INTEGER NOT NULL CHECK (amount_agorot > 0),
  description     TEXT NOT NULL DEFAULT '',
  request_date    TEXT NOT NULL,
  expected_method TEXT NOT NULL DEFAULT 'bank_transfer',
  status          TEXT NOT NULL DEFAULT 'open', -- open | partial | paid | cancelled (derived from transactions)
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX idx_pr_customer ON payment_requests(customer_id);
CREATE INDEX idx_pr_status ON payment_requests(status);

-- One row per money movement actually confirmed by the owner. Never created automatically.
CREATE TABLE payment_transactions (
  id                 TEXT PRIMARY KEY,
  payment_request_id TEXT NOT NULL REFERENCES payment_requests(id) ON DELETE RESTRICT,
  amount_agorot      INTEGER NOT NULL CHECK (amount_agorot > 0),
  paid_date          TEXT NOT NULL,
  method             TEXT NOT NULL,
  bank_reference     TEXT NOT NULL DEFAULT '',
  note               TEXT NOT NULL DEFAULT '',
  confirmed_at       TEXT NOT NULL
);
CREATE INDEX idx_pt_request ON payment_transactions(payment_request_id);
CREATE INDEX idx_pt_paid ON payment_transactions(paid_date);

CREATE TABLE receipts (
  id              TEXT PRIMARY KEY,
  transaction_id  TEXT NOT NULL UNIQUE REFERENCES payment_transactions(id) ON DELETE RESTRICT,
  provider        TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status          TEXT NOT NULL DEFAULT 'pending', -- pending | issuing | issued | failed
  outcome_unknown INTEGER NOT NULL DEFAULT 0,      -- 1 = provider may have created it; retry needs manual check
  receipt_number  TEXT,
  provider_ref    TEXT,
  is_mock         INTEGER NOT NULL DEFAULT 0,
  attempts        INTEGER NOT NULL DEFAULT 0,
  last_error      TEXT,
  issuing_since   TEXT,
  issued_at       TEXT,
  email_status    TEXT NOT NULL DEFAULT 'not_sent', -- not_sent | sent | failed | not_supported
  email_error     TEXT,
  email_sent_at   TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX idx_receipts_status ON receipts(status);

-- ---------- communication & history ----------

CREATE TABLE communications (
  id                TEXT PRIMARY KEY,
  customer_id       TEXT REFERENCES customers(id) ON DELETE CASCADE,
  lead_id           TEXT REFERENCES leads(id) ON DELETE SET NULL,
  case_id           TEXT REFERENCES cases(id) ON DELETE SET NULL,
  channel           TEXT NOT NULL, -- whatsapp | email | phone | meeting | note
  direction         TEXT NOT NULL DEFAULT 'outbound',
  category          TEXT NOT NULL DEFAULT 'general',
  template_id       TEXT REFERENCES message_templates(id) ON DELETE SET NULL,
  to_address        TEXT NOT NULL DEFAULT '',
  subject           TEXT NOT NULL DEFAULT '',
  body              TEXT NOT NULL DEFAULT '',
  note              TEXT NOT NULL DEFAULT '',
  status            TEXT NOT NULL DEFAULT 'logged', -- logged | sending | sent | failed
  provider_id       TEXT,
  error             TEXT,
  attempts          INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX idx_comm_customer ON communications(customer_id, created_at);
CREATE INDEX idx_comm_lead ON communications(lead_id);

-- Business timeline shown on customer / lead / case pages.
CREATE TABLE activity_events (
  id          TEXT PRIMARY KEY,
  customer_id TEXT REFERENCES customers(id) ON DELETE CASCADE,
  lead_id     TEXT REFERENCES leads(id) ON DELETE SET NULL,
  case_id     TEXT REFERENCES cases(id) ON DELETE SET NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  type        TEXT NOT NULL,
  summary     TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_activity_customer ON activity_events(customer_id, created_at);
CREATE INDEX idx_activity_lead ON activity_events(lead_id, created_at);
CREATE INDEX idx_activity_case ON activity_events(case_id, created_at);
CREATE INDEX idx_activity_created ON activity_events(created_at);

CREATE TABLE notifications (
  id          TEXT PRIMARY KEY,
  message     TEXT NOT NULL,
  entity_type TEXT,
  entity_id   TEXT,
  read_at     TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_notifications_unread ON notifications(read_at, created_at);

CREATE TABLE automation_executions (
  id         TEXT PRIMARY KEY,
  rule_id    TEXT NOT NULL REFERENCES automation_rules(id) ON DELETE CASCADE,
  event_key  TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'running', -- running | succeeded | failed | skipped
  detail     TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  finished_at TEXT,
  UNIQUE (rule_id, event_key)
);
CREATE INDEX idx_exec_created ON automation_executions(created_at);

-- Security audit trail. Stores ids and action names only — never personal values.
CREATE TABLE audit_log (
  id          TEXT PRIMARY KEY,
  action      TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT,
  ip          TEXT NOT NULL DEFAULT '',
  details     TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_audit_created ON audit_log(created_at);

-- External calls (receipt provider, email). No request/response bodies.
CREATE TABLE integration_log (
  id          TEXT PRIMARY KEY,
  provider    TEXT NOT NULL,
  operation   TEXT NOT NULL,
  entity_id   TEXT,
  ok          INTEGER NOT NULL,
  http_status INTEGER,
  error       TEXT,
  duration_ms INTEGER,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_integration_created ON integration_log(created_at);
