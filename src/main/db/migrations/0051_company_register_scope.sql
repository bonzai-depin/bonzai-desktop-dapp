-- The register is kept per business. Teams whose billing terms bill as one business (the same SIREN) read one
-- register, and so do teams the owner joined; any other team has its own. Two unrelated businesses on one device
-- are never compared, and an answer the owner gives holds only in the register it was given in.
-- Additive: a column with a default, a non-unique index and two new tables. Nothing here can fail on a row an
-- existing database holds; 0048's tables and its answers are kept as they are.
ALTER TABLE company_register ADD COLUMN scope TEXT NOT NULL DEFAULT '';
CREATE INDEX idx_company_register_scope ON company_register(scope, kind, subject_key, fact);
CREATE TABLE company_register_scoped_answers (
  scope TEXT NOT NULL,
  kind TEXT NOT NULL,
  subject_key TEXT NOT NULL,
  fact TEXT NOT NULL,
  value TEXT NOT NULL,
  among TEXT NOT NULL,
  answered_by TEXT,
  answered_at INTEGER NOT NULL,
  PRIMARY KEY (scope, kind, subject_key, fact)
);
CREATE TABLE company_register_joins (
  team_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  other_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  joined_by TEXT,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (team_id, other_id)
);
