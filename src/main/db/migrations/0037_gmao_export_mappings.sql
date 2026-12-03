-- A client's own layout for the files exported to them: column names and order, date format,
-- separator and their words for a type or a state. One per client, set by the owner.
CREATE TABLE gmao_export_mappings (
 client_id TEXT PRIMARY KEY REFERENCES gmao_clients(id) ON DELETE CASCADE,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 data TEXT NOT NULL,
 updated_by TEXT,
 updated_at INTEGER NOT NULL
);
