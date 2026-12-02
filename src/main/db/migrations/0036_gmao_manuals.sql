-- Technical documents the owner imports for a model of equipment: manuals, diagrams, procedures.
-- Their text is kept page by page so that a search can name the page it found. Only files the
-- owner provided are here; nothing is fetched from anywhere.
CREATE TABLE gmao_manuals (
 id TEXT PRIMARY KEY,
 company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 title TEXT NOT NULL,
 kind TEXT NOT NULL DEFAULT 'manual',
 brand TEXT,
 -- JSON list of the model references the document covers, as the owner typed them.
 models TEXT NOT NULL DEFAULT '[]',
 blob_id TEXT NOT NULL,
 blob_ext TEXT NOT NULL,
 original_name TEXT,
 page_count INTEGER NOT NULL,
 -- JSON list of page numbers with no text to index (scans).
 unread_pages TEXT NOT NULL DEFAULT '[]',
 added_by TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX gmao_manuals_file ON gmao_manuals(company_id, blob_id);
CREATE TABLE gmao_manual_pages (
 manual_id TEXT NOT NULL REFERENCES gmao_manuals(id) ON DELETE CASCADE,
 page INTEGER NOT NULL,
 text TEXT NOT NULL,
 PRIMARY KEY (manual_id, page)
);
