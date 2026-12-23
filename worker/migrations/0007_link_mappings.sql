CREATE TABLE IF NOT EXISTS link_mappings (
  short_key TEXT PRIMARY KEY,
  target_url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

