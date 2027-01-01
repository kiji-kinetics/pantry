-- Global database patch: the shared screen sign-in (FND-06).
--   Table control_session: screen_id, screen_organisation_id, screen_name.
--   Index idx_control_session_screen.
-- The columns are null for each session that exists, so this patch changes no
-- sign-in. Apply it to the global database (DB) BEFORE the Platform upload: the
-- new Platform reads the columns at each request.
--   wrangler d1 execute <global database> --env production --remote --file workers/platform/scripts/shared-screen-global-d1-patch.sql
-- A second run stops at the first line with "duplicate column name" and changes
-- nothing.
ALTER TABLE control_session ADD COLUMN screen_id TEXT;
ALTER TABLE control_session ADD COLUMN screen_organisation_id TEXT;
ALTER TABLE control_session ADD COLUMN screen_name TEXT;
CREATE INDEX idx_control_session_screen
  ON control_session (screen_organisation_id)
  WHERE screen_organisation_id IS NOT NULL;
