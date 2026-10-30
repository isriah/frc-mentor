-- Students and mentors. Only people on this roster can sign in.
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  github_login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  github_id INTEGER UNIQUE,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'mentor')),
  active INTEGER NOT NULL DEFAULT 1,
  -- A note for mentors, such as "programming, 2nd year". Full names aren't needed.
  label TEXT,
  -- Overrides DAILY_LIMIT_USD for this person when set.
  daily_limit_usd REAL,
  disclosure_accepted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT
);

-- Sign-in tokens, stored as SHA-256 hashes. kind: extension (VS Code), dashboard (browser cookie), api (reports).
CREATE TABLE sessions (
  id INTEGER PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('extension', 'dashboard', 'api')),
  label TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id, kind);

-- One-time codes that turn a VS Code sign-in into a dashboard browser session.
CREATE TABLE login_codes (
  code_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL
);

CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT,
  workspace TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  -- Input tokens of the latest model call, to stop conversations that grow too long.
  last_input_tokens INTEGER NOT NULL DEFAULT 0,
  -- While the extension runs tools: the server's own tool results and the tool calls it's waiting on.
  pending_json TEXT,
  -- Set while a turn is running, so two turns can't interleave.
  busy_until TEXT
);
CREATE INDEX conversations_user ON conversations (user_id, updated_at);
CREATE INDEX conversations_updated ON conversations (updated_at);

-- Every message, exactly as sent to and received from the model.
-- kind: student (typed by the student), tool_results, assistant,
--       blocked (stopped by the safety screen), dropped (refused or cut off; never resent to the model)
CREATE TABLE messages (
  id INTEGER PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  seq INTEGER NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  kind TEXT NOT NULL CHECK (kind IN ('student', 'tool_results', 'assistant', 'blocked', 'dropped')),
  content_json TEXT NOT NULL,
  -- What a person reads: the student's own words, or the mentor's reply text.
  display_text TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (conversation_id, seq)
);

-- One row per model call, for usage and cost reports. No message content.
CREATE TABLE usage (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  conversation_id TEXT,
  purpose TEXT NOT NULL CHECK (purpose IN ('mentor', 'screen_input', 'screen_output')),
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cache_read_tokens INTEGER NOT NULL DEFAULT 0,
  cache_write_tokens INTEGER NOT NULL DEFAULT 0,
  web_searches INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX usage_created ON usage (created_at);
CREATE INDEX usage_user ON usage (user_id, created_at);

-- Things a mentor should look at: safety-screen hits, refusals, code-rule slips, and student feedback.
CREATE TABLE flags (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  conversation_id TEXT,
  message_id INTEGER,
  source TEXT NOT NULL CHECK (source IN ('input_screen', 'output_screen', 'code_rule', 'refusal', 'feedback')),
  category TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'urgent')),
  detail TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  resolution_note TEXT,
  resolved_by INTEGER REFERENCES users(id),
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX flags_status ON flags (status, created_at);

-- The mentor's notes about each student's coding growth (one Markdown document per student).
CREATE TABLE notes (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  content TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
