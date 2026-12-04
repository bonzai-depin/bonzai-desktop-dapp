-- When a technician is not available: dated absences (a day, a range, a half day) and regular
-- days off (every Wednesday, every Friday afternoon). The week and slot proposals leave those
-- times free. The note is the owner's own and never leaves this device.
CREATE TABLE gmao_technician_absences (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 technician TEXT NOT NULL,
 -- 'dates' uses from_day..to_day (YYYY-MM-DD); 'weekly' uses weekday (1 Monday .. 5 Friday).
 kind TEXT NOT NULL DEFAULT 'dates',
 from_day TEXT,
 to_day TEXT,
 weekday INTEGER,
 -- 'day', 'morning' or 'afternoon'
 part TEXT NOT NULL DEFAULT 'day',
 note TEXT,
 created_by TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE INDEX gmao_technician_absences_team ON gmao_technician_absences(company_id, technician);
