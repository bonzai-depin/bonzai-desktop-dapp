-- An entry from a technician's phone that this device did not take, and why: its work order is closed, is another
-- technician's now or is not one of this team's, or the entry itself could not be read. One row an entry, so the
-- owner is told what was refused. Nothing the technician typed is kept here: the entry stays on the phone. A row
-- leaves when its entry is received after all. Additive: no row until a refusal.
CREATE TABLE gmao_field_refusals (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 link_id TEXT NOT NULL REFERENCES gmao_technician_links(id) ON DELETE CASCADE,
 entry_key TEXT NOT NULL,
 work_order_id TEXT,
 reason TEXT NOT NULL,
 refused_at INTEGER NOT NULL,
 UNIQUE(link_id, entry_key)
);
CREATE INDEX gmao_field_refusals_company ON gmao_field_refusals(company_id, refused_at);
