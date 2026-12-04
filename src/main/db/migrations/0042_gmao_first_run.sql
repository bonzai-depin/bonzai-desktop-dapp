-- The first steps of a maintenance team: which ones the owner chose to skip, and whether the guide
-- was put away. What is done is never stored here: it is read from the records themselves.
CREATE TABLE gmao_first_run (
 company_id TEXT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
 skipped TEXT NOT NULL DEFAULT '[]',
 dismissed_at INTEGER,
 updated_at INTEGER NOT NULL
);
-- A team already at work is not walked through its first steps again.
INSERT INTO gmao_first_run(company_id, skipped, dismissed_at, updated_at)
 SELECT company_id, '[]', CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000
 FROM gmao_work_orders GROUP BY company_id;
