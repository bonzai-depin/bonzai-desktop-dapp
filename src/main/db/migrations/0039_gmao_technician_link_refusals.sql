-- Entries a technician's link sent that this device did not take (disk nearly full, or too many
-- already waiting for review): how many, when and why, so the owner is told instead of the phone
-- retrying in silence.
ALTER TABLE gmao_technician_links ADD COLUMN refused_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE gmao_technician_links ADD COLUMN refused_at INTEGER;
ALTER TABLE gmao_technician_links ADD COLUMN refused_reason TEXT;
