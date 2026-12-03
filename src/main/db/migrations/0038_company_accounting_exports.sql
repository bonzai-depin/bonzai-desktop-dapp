-- Sales entries handed to an accounting package: the accountant's account numbers, one row per
-- team, and one row per file produced, naming the invoices it carried so none is exported twice.
CREATE TABLE company_accounting_settings (
 company_id TEXT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
 data TEXT NOT NULL,
 updated_by TEXT,
 updated_at INTEGER NOT NULL
);
CREATE TABLE company_accounting_exports (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 created_at INTEGER NOT NULL,
 created_by TEXT NOT NULL,
 filename TEXT NOT NULL,
 sha256 TEXT NOT NULL,
 line_count INTEGER NOT NULL,
 invoices TEXT NOT NULL
);
CREATE INDEX idx_company_accounting_exports_company ON company_accounting_exports(company_id, created_at);
