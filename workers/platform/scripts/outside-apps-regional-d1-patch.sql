-- Regional database patch: the outside AI apps of an Organisation (MCP-01).
--   Table outside_app_permission: an owner or admin allows outside apps.
--   Table outside_app_connection: the connections of the members.
-- Both tables are new, and no other table refers to them.
--
-- The new Platform reads them on Settings, in the daily pass, at the removal of
-- a member and at each call of an outside app. Apply this patch to each deployed
-- REGIONAL database BEFORE the Platform upload:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/outside-apps-regional-d1-patch.sql
-- A second run changes nothing.
-- An owner or admin allows outside AI apps for the Organisation (MCP-01). A
-- row is the allow. With no row, no outside app gets an answer.
CREATE TABLE IF NOT EXISTS outside_app_permission (
  organisation_id TEXT PRIMARY KEY REFERENCES organisation (organisation_id),
  allowed_by_user_id TEXT NOT NULL CHECK (
    length(allowed_by_user_id) BETWEEN 1 AND 200
  ),
  allowed_at INTEGER NOT NULL CHECK (allowed_at >= 0)
) STRICT;
-- One connection: one person, one Organisation and one outside app (MCP-01).
-- The connection lives while its row is here, and each call reads the row.
-- `reads_used` has the time of the last use of each read, by the name of its
-- tool. A row holds no token, no text of a person and no text of a record.
CREATE TABLE IF NOT EXISTS outside_app_connection (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  connection_id TEXT NOT NULL CHECK (
    length(connection_id) = 36 AND connection_id GLOB 'oac_*'
  ),
  person_id TEXT NOT NULL CHECK (length(person_id) BETWEEN 1 AND 200),
  user_id TEXT NOT NULL CHECK (length(user_id) BETWEEN 1 AND 200),
  app TEXT NOT NULL CHECK (length(app) BETWEEN 1 AND 60),
  connected_at INTEGER NOT NULL CHECK (connected_at >= 0),
  -- The last sign-in or call. A connection ends 30 days after it.
  last_active_at INTEGER NOT NULL CHECK (last_active_at >= connected_at),
  reads_used TEXT NOT NULL CHECK (json_valid(reads_used)),
  PRIMARY KEY (organisation_id, connection_id),
  UNIQUE (organisation_id, person_id, app)
) STRICT;
