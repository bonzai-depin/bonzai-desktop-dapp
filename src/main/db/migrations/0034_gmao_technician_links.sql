-- Remote access for one technician of a maintenance company to the work orders assigned to them,
-- and what they send back from the field. Only the SHA-256 of a link's secret is kept.
CREATE TABLE gmao_technician_links (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 technician TEXT NOT NULL,
 token_hash TEXT NOT NULL UNIQUE,
 created_by TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 revoked_at INTEGER,
 revoked_by TEXT,
 last_access_at INTEGER,
 access_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX gmao_technician_links_company ON gmao_technician_links(company_id, created_at);
-- One row per entry a phone sent. The key is chosen by the phone, so an entry queued offline and
-- sent twice is kept once. An entry changes nothing by itself: it points at the proposal it became.
CREATE TABLE gmao_field_entries (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 link_id TEXT NOT NULL REFERENCES gmao_technician_links(id) ON DELETE CASCADE,
 work_order_id TEXT NOT NULL REFERENCES gmao_work_orders(id) ON DELETE CASCADE,
 entry_key TEXT NOT NULL,
 kind TEXT NOT NULL,
 source_id TEXT,
 recorded_at INTEGER,
 received_at INTEGER NOT NULL,
 UNIQUE(link_id, entry_key)
);
CREATE INDEX gmao_field_entries_company ON gmao_field_entries(company_id, received_at);
