-- Work found in the owner's mail and calendar: what the owner decided about each proposal. The proposals are
-- read again by code from the team's intake each time; only the owner's decision is kept, so a proposal handed
-- to the team or set aside is not proposed again. The table is new: its primary key cannot meet an existing row.
CREATE TABLE company_work_found (
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('handed', 'dismissed')),
  task_id TEXT,
  decided_at INTEGER NOT NULL,
  PRIMARY KEY (company_id, id)
);
