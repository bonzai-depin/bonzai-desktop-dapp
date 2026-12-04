-- A technician's link belongs to the first phone that uses it. Only the SHA-256 of that phone's
-- secret is kept here. A link opened before this change has no phone yet and takes its next one.
-- Attempts from another device are counted so the owner sees a forwarded link.
ALTER TABLE gmao_technician_links ADD COLUMN device_hash TEXT;
ALTER TABLE gmao_technician_links ADD COLUMN bound_at INTEGER;
ALTER TABLE gmao_technician_links ADD COLUMN other_device_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE gmao_technician_links ADD COLUMN other_device_at INTEGER;
