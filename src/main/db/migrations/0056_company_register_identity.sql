-- Review 32: a disagreement belongs to the records that disagree, not to the name they share. Each record found
-- holding a value of a disputed fact is kept here with that fact and the name the question was asked under: a record
-- renamed or saved again stays in the question until the records it was asked between agree.
-- A customer saved by a team's agent keeps the values a person last entered beside its own (written_by,
-- person_values), as suppliers already do: an agent's write is cited as an agent's, never as a person's record.
-- Additive: a new table, two non-unique indexes and two nullable columns. Nothing here can fail on a row an existing
-- database holds.
CREATE TABLE company_register_disputes (
  scope TEXT NOT NULL,
  kind TEXT NOT NULL,
  subject_key TEXT NOT NULL,
  subject TEXT NOT NULL,
  fact TEXT NOT NULL,
  team_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  source_kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  opened_at INTEGER NOT NULL,
  PRIMARY KEY (scope, kind, subject_key, fact, team_id, source_kind, source_id)
);
CREATE INDEX idx_company_register_disputes_record ON company_register_disputes(team_id, source_kind, source_id);
CREATE INDEX idx_company_register_record ON company_register(source_team_id, source_kind, source_id, kind, fact);
ALTER TABLE gmao_clients ADD COLUMN written_by TEXT;
ALTER TABLE gmao_clients ADD COLUMN person_values TEXT;
