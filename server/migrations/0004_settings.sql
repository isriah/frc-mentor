-- Settings mentors change on the dashboard. They override the wrangler.jsonc defaults and survive deploys.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Every change, so mentors can see who changed what (for example, why costs went up).
-- value is null when a setting went back to its wrangler.jsonc default.
CREATE TABLE setting_changes (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL,
  value TEXT,
  user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
