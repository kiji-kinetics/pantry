-- Global database patch: Refactor 19, step 5. The CHECK list of
-- provider_manifest names only the providers that remain in code
-- (ConnectionProvider: slack, gmail, whatsapp, google_drive and square).
-- SQLite cannot change a CHECK in place, so the table is rebuilt: a new table,
-- a copy of every row, a drop of the old table and a rename. No table refers
-- to provider_manifest, and it has no index or trigger. A row of a removed
-- provider is deleted first; the data patches of steps 9 and 10 deleted them,
-- so the delete normally deletes nothing.
--
-- The Platform before this release reads only the rows that stay. Apply to the
-- deployed GLOBAL database AFTER the Platform upload, with the regional patch
-- refactor-19-provider-checks-regional-d1-patch.sql:
--   wrangler d1 execute <global database> --env production --remote --file workers/platform/scripts/refactor-19-provider-checks-global-d1-patch.sql
-- A remote file runs as one unit. A second run deletes nothing and makes the
-- same table again.
PRAGMA defer_foreign_keys = true;

DELETE FROM provider_manifest WHERE provider NOT IN ('slack', 'gmail', 'whatsapp', 'google_drive', 'square');

CREATE TABLE provider_manifest_next (
  provider TEXT NOT NULL CHECK (
    provider IN ('slack', 'gmail', 'whatsapp', 'google_drive', 'square')
  ),
  manifest_version INTEGER NOT NULL CHECK (manifest_version > 0),
  environment TEXT NOT NULL CHECK (environment IN ('development', 'production')),
  required_scopes TEXT NOT NULL CHECK (json_valid(required_scopes)),
  optional_scopes TEXT NOT NULL CHECK (json_valid(optional_scopes)),
  webhook_registrations TEXT NOT NULL CHECK (json_valid(webhook_registrations)),
  discovery_capabilities TEXT NOT NULL CHECK (json_valid(discovery_capabilities)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, manifest_version, environment)
);

INSERT INTO provider_manifest_next (
  provider, manifest_version, environment, required_scopes, optional_scopes,
  webhook_registrations, discovery_capabilities, created_at
)
SELECT
  provider, manifest_version, environment, required_scopes, optional_scopes,
  webhook_registrations, discovery_capabilities, created_at
FROM provider_manifest;

DROP TABLE provider_manifest;

ALTER TABLE provider_manifest_next RENAME TO provider_manifest;
