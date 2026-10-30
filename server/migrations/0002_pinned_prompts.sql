-- Each conversation keeps the system prompt, tools, model and effort it started with. Changing
-- any of them partway through would restart the prompt cache, and changing the prompt or tools
-- invalidates the model's earlier reasoning (on newer accounts the API rejects the request).
-- Prompt and setting changes therefore apply to new conversations.
CREATE TABLE prompt_versions (
  hash TEXT PRIMARY KEY,
  system TEXT NOT NULL,
  tools_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

ALTER TABLE conversations ADD COLUMN prompt_hash TEXT REFERENCES prompt_versions(hash);
ALTER TABLE conversations ADD COLUMN model TEXT;
ALTER TABLE conversations ADD COLUMN effort TEXT;
