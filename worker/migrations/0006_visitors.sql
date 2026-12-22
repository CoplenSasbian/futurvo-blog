CREATE TABLE IF NOT EXISTS visitors (
  fingerprint TEXT PRIMARY KEY,
  visits INTEGER NOT NULL DEFAULT 1,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  colo TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  last_path TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_visitors_last_seen ON visitors(last_seen_at DESC, fingerprint ASC);
