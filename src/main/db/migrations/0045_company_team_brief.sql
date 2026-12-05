-- What maintenance had alone, for every team: standing instructions, prepared actions with one
-- decision each, kinds the owner lets go without asking, and what the owner corrected.

-- A standing instruction: a fixed rule and whole numbers, kept with the sentence the owner wrote.
CREATE TABLE company_team_rules (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 domain TEXT NOT NULL,
 rule TEXT NOT NULL,
 params TEXT NOT NULL,
 sentence TEXT,
 enabled INTEGER NOT NULL DEFAULT 1,
 approved_by TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE INDEX company_team_rules_company ON company_team_rules(company_id, enabled, domain);

-- What the team prepared for the owner to decide. One row per subject and kind; a decided action
-- is never proposed again.
CREATE TABLE company_team_actions (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 domain TEXT NOT NULL,
 kind TEXT NOT NULL,
 request_key TEXT NOT NULL,
 record_id TEXT,
 rule_id TEXT,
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
CREATE INDEX company_team_actions_company ON company_team_actions(company_id, status, kind);
CREATE INDEX company_team_actions_decided ON company_team_actions(company_id, kind, decided_at);

-- Kinds of action the owner lets go without asking.
CREATE TABLE company_team_autonomy (
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 kind TEXT NOT NULL,
 enabled_at INTEGER NOT NULL,
 enabled_by TEXT NOT NULL,
 PRIMARY KEY(company_id, kind)
);

-- What the owner corrected in a proposal: the words that were read, and what they meant.
CREATE TABLE company_team_corrections (
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 domain TEXT NOT NULL,
 field TEXT NOT NULL,
 heard TEXT NOT NULL,
 meant TEXT NOT NULL,
 uses INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(company_id, domain, field, heard)
);
