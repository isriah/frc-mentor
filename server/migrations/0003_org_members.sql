-- People who got in through GitHub org membership (GITHUB_ORG) rather than a mentor adding them.
-- Their membership is checked again at every sign-in, so they lose access when they leave the org.
ALTER TABLE users ADD COLUMN via_org INTEGER NOT NULL DEFAULT 0;
