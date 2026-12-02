-- A client's agreement to a quote, given on its own page through a link the owner allowed to. Off
-- for every link unless switched on. An agreement is a statement by a named person at a time; the
-- quote is accepted only when the owner accepts it, and it is never a purchase order.
ALTER TABLE gmao_client_links ADD COLUMN can_approve INTEGER NOT NULL DEFAULT 0;
CREATE TABLE gmao_client_quote_approvals (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 client_id TEXT NOT NULL REFERENCES gmao_clients(id) ON DELETE CASCADE,
 link_id TEXT NOT NULL REFERENCES gmao_client_links(id) ON DELETE CASCADE,
 quote_id TEXT NOT NULL REFERENCES gmao_quotes(id) ON DELETE CASCADE,
 signer TEXT NOT NULL,
 -- The total the client had in front of them: an agreement holds for that amount only.
 total_cents INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'received',
 created_at INTEGER NOT NULL,
 decided_at INTEGER,
 decided_by TEXT
);
CREATE INDEX gmao_client_quote_approvals_company ON gmao_client_quote_approvals(company_id, status, created_at);
CREATE UNIQUE INDEX gmao_client_quote_approvals_waiting ON gmao_client_quote_approvals(quote_id) WHERE status='received';
