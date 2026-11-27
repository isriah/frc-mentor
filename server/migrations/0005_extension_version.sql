-- The FRC Mentor extension version each person last used, so mentors can see who hasn't updated.
-- Null until they use version 0.1.3 or later, the first that reports it.
ALTER TABLE users ADD COLUMN extension_version TEXT;
