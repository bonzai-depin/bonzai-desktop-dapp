-- The hours a maintenance team works, as its owner entered them: its working days (1 Monday .. 7 Sunday), its
-- opening and closing time on the team's own clock ("HH:MM"), and the days it closes though the week says it
-- works (public holidays). One row a team. A contract deadline counts every hour; it is read against these hours
-- and against the on-call periods gmao_on_call_shifts already keeps. Additive: no row until the owner enters the
-- hours, and nothing is read against them before.
CREATE TABLE gmao_duty_hours (
 company_id TEXT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
 days TEXT NOT NULL,
 opens TEXT NOT NULL,
 closes TEXT NOT NULL,
 closed_days TEXT NOT NULL DEFAULT '[]',
 set_by TEXT NOT NULL,
 set_at INTEGER NOT NULL
);
