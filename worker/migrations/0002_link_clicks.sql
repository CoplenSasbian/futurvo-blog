CREATE TABLE IF NOT EXISTS link_clicks (
  type TEXT NOT NULL CHECK (type IN ('external', 'mapping')),
  link_key TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (type, link_key)
);
