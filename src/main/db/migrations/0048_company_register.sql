-- The company register: one row per fact a team's record states about a customer, a site, a person, a supplier,
-- a term or who decides, with the record it came from and the date that record last changed. Code rebuilds the
-- rows from the records; a model never writes one. Two current values for one fact make it disputed until the
-- owner chooses; the choice is kept with the values it chose among, and holds only while those values stand.
-- Both tables are new: their unique keys cannot meet an existing row.
CREATE TABLE company_register (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  subject_key TEXT NOT NULL,
  subject TEXT NOT NULL,
  fact TEXT NOT NULL,
  value TEXT NOT NULL,
  source_team_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  source_kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_company_register_source ON company_register(kind, subject_key, fact, source_team_id, source_kind, source_id);
CREATE INDEX idx_company_register_fact ON company_register(kind, subject_key, fact);
CREATE TABLE company_register_answers (
  kind TEXT NOT NULL,
  subject_key TEXT NOT NULL,
  fact TEXT NOT NULL,
  value TEXT NOT NULL,
  among TEXT NOT NULL,
  answered_by TEXT,
  answered_at INTEGER NOT NULL,
  PRIMARY KEY (kind, subject_key, fact)
);
