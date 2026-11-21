-- Remote access for one client of a maintenance company to its own planning and work orders.
-- Only the SHA-256 of a link's secret is kept: the link itself is shown once, when it is created.
CREATE TABLE gmao_client_links (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 client_id TEXT NOT NULL REFERENCES gmao_clients(id) ON DELETE CASCADE,
 token_hash TEXT NOT NULL UNIQUE,
 label TEXT,
 created_by TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 revoked_at INTEGER,
 revoked_by TEXT,
 last_access_at INTEGER,
 access_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX gmao_client_links_client ON gmao_client_links(company_id, client_id, created_at);
-- One listener for the app, on this computer only.
CREATE TABLE gmao_client_portal (
 id TEXT PRIMARY KEY CHECK(id = 'portal'),
 port INTEGER NOT NULL,
 public_url TEXT,
 updated_at INTEGER NOT NULL
);
