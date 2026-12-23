ALTER TABLE link_mappings ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_link_mappings_status_updated ON link_mappings(enabled, updated_at DESC);

