-- How each proposal was decided, and what it brought into being, so an automatic filing can be undone.
ALTER TABLE company_intake_actions ADD COLUMN decision TEXT;
ALTER TABLE company_intake_actions ADD COLUMN created_records TEXT;
ALTER TABLE company_intake_actions ADD COLUMN decided_at INTEGER;
ALTER TABLE company_intake_actions ADD COLUMN undone_at INTEGER;
-- Kinds of internal, reversible record the owner chose to have filed without review.
CREATE TABLE gmao_autonomy (
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 kind TEXT NOT NULL,
 enabled_at INTEGER NOT NULL,
 enabled_by TEXT NOT NULL,
 PRIMARY KEY(company_id, kind)
);
-- When the owner last looked at the brief: "since you last looked".
CREATE TABLE gmao_brief_views (
 company_id TEXT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
 seen_at INTEGER NOT NULL,
 previous_seen_at INTEGER
);
-- Standing instructions, stored as fixed rules the owner can read back. No model reads these at run time.
CREATE TABLE gmao_policies (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 client_id TEXT REFERENCES gmao_clients(id) ON DELETE CASCADE,
 rule TEXT NOT NULL,
 params TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1,
 approved_by TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE INDEX gmao_policies_company ON gmao_policies(company_id, enabled, rule);
-- Where an incoming message goes, by sender, recipient alias, subject or folder. First match wins.
CREATE TABLE company_mail_routes (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 position INTEGER NOT NULL,
 conditions TEXT NOT NULL,
 outcome TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE INDEX company_mail_routes_company ON company_mail_routes(company_id, enabled, position);
-- A register layout the owner mapped once: the header signature, the meaning of the tab and of each column.
CREATE TABLE gmao_sheet_layouts (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 signature TEXT NOT NULL,
 role TEXT NOT NULL,
 columns TEXT NOT NULL,
 sample TEXT,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 UNIQUE(company_id, signature)
);
-- A remote link may let its client submit a request. Off unless the owner turns it on for that link.
ALTER TABLE gmao_client_links ADD COLUMN can_request INTEGER NOT NULL DEFAULT 0;
-- What a client submitted through its link: untrusted, without effect until the owner accepts it.
CREATE TABLE gmao_client_requests (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 client_id TEXT NOT NULL REFERENCES gmao_clients(id) ON DELETE CASCADE,
 link_id TEXT NOT NULL REFERENCES gmao_client_links(id) ON DELETE CASCADE,
 data TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'received',
 work_order_id TEXT REFERENCES gmao_work_orders(id) ON DELETE SET NULL,
 created_at INTEGER NOT NULL,
 decided_at INTEGER,
 decided_by TEXT
);
CREATE INDEX gmao_client_requests_company ON gmao_client_requests(company_id, status, created_at);
