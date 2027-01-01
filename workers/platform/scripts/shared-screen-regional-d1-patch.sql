-- Regional database patch: the shared screen sign-in (FND-06, FND-12).
--   Table operation_decision: decided_screen_id, the screen that answered.
--   Table activity: screen_name, the screen that acted.
-- Both columns are null for each row that exists. Apply this patch to each
-- deployed REGIONAL database BEFORE the Platform upload: the new Platform writes
-- both columns.
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/shared-screen-regional-d1-patch.sql
-- A second run stops at the first line with "duplicate column name" and changes
-- nothing.
ALTER TABLE operation_decision ADD COLUMN decided_screen_id TEXT;
ALTER TABLE activity ADD COLUMN screen_name TEXT CHECK (
  screen_name IS NULL OR length(screen_name) BETWEEN 1 AND 80
);
