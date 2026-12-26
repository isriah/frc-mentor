-- Work plans mentors write for students, such as a list of tasks for one robot project. New
-- conversations get a short list of the active plans, and the mentor loads one when a student
-- is working on it.
CREATE TABLE plans (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  -- The project's folder name in VS Code. Null when the plan isn't about one project.
  workspace TEXT,
  -- Markdown. Its ## and ### headings are the task list the mentor sees before loading it.
  content TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
