-- Global database patch: the trial of Kiji AI (BIL-01). A new empty table, so
-- this patch changes no shop. Apply to the global database (DB) before the
-- release.
CREATE TABLE IF NOT EXISTS kiji_ai_trial (
  user_id TEXT PRIMARY KEY REFERENCES app_user (user_id),
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  given_at INTEGER NOT NULL CHECK (given_at > 0)
) STRICT;
