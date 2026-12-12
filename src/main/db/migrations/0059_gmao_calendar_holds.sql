-- The owner's standing instruction that the team writes each planned visit in the team's connected calendar, and
-- what that calendar was asked to hold for each work order. One instruction a team: given under the owner's name,
-- for one connected calendar account, and gone with that account or when the owner takes it back. One hold a work
-- order: the event, the instants and the version of the visit it holds, and how the last attempt went (held,
-- failed, released). Additive: no row until the owner gives the instruction, and nothing is written to a calendar
-- before.
CREATE TABLE gmao_calendar_link (
 company_id TEXT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
 connector_id TEXT NOT NULL REFERENCES connectors(id) ON DELETE CASCADE,
 calendar_id TEXT NOT NULL,
 approved_by TEXT NOT NULL,
 approved_at INTEGER NOT NULL
);
CREATE TABLE gmao_calendar_holds (
 work_order_id TEXT PRIMARY KEY REFERENCES gmao_work_orders(id) ON DELETE CASCADE,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 connector_id TEXT NOT NULL,
 calendar_id TEXT NOT NULL,
 event_id TEXT NOT NULL,
 starts_at INTEGER,
 ends_at INTEGER,
 version TEXT,
 status TEXT NOT NULL,
 error TEXT,
 receipt TEXT,
 attempted_at INTEGER NOT NULL,
 held_at INTEGER,
 updated_at INTEGER NOT NULL
);
CREATE INDEX gmao_calendar_holds_company ON gmao_calendar_holds(company_id, status, updated_at);
