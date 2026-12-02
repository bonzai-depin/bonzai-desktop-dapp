-- What the team prepared for the owner to decide: an acknowledgement, a slot, a visit date, and
-- later kinds of prepared work. One row per subject and kind; a decided action is never proposed again.
CREATE TABLE gmao_actions (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 kind TEXT NOT NULL,
 request_key TEXT NOT NULL,
 work_order_id TEXT REFERENCES gmao_work_orders(id) ON DELETE CASCADE,
 client_id TEXT REFERENCES gmao_clients(id) ON DELETE CASCADE,
 -- The standing instruction it came from, kept as written even if that instruction is later removed.
 policy_id TEXT,
 payload TEXT NOT NULL,
 -- Text meant for someone outside the team, who wrote it, and whether every fact in it is on record.
 draft TEXT,
 drafter TEXT,
 grounded INTEGER NOT NULL DEFAULT 1,
 issues TEXT,
 status TEXT NOT NULL DEFAULT 'proposed',
 decision TEXT,
 decided_by TEXT,
 decided_at INTEGER,
 result TEXT,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 UNIQUE(company_id, request_key)
);
CREATE INDEX gmao_actions_company ON gmao_actions(company_id, status, kind);
CREATE INDEX gmao_actions_decided ON gmao_actions(company_id, kind, decided_at);
-- Kinds of action the owner lets go without asking, for every client ('') or for one.
CREATE TABLE gmao_action_autonomy (
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 kind TEXT NOT NULL,
 client_id TEXT NOT NULL DEFAULT '',
 enabled_at INTEGER NOT NULL,
 enabled_by TEXT NOT NULL,
 PRIMARY KEY(company_id, kind, client_id)
);
