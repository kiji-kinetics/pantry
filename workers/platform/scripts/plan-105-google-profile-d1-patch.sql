-- Plan 105: the shop's Google Business Profile. Adds google_profile_link, one
-- row for an Organisation: the sign-in that is in progress, the Vault handle
-- of the tokens, the chosen location and the profile as Pantry last read it.
-- A new table: no row changes. Apply once to each deployed regional database
-- before the release that reads the table.
CREATE TABLE IF NOT EXISTS google_profile_link (
  organisation_id TEXT PRIMARY KEY REFERENCES organisation (organisation_id),
  state_hash TEXT,
  pkce_verifier TEXT,
  state_expires_at INTEGER,
  started_by_user_id TEXT,
  return_path TEXT,
  credential_ref TEXT,
  account_name TEXT,
  location_name TEXT,
  link_state TEXT NOT NULL DEFAULT 'not_connected' CHECK (link_state IN ('not_connected', 'waiting_for_google', 'reconnect', 'choose_location', 'connected')),
  profile_json TEXT CHECK (profile_json IS NULL OR json_valid(profile_json)),
  profile_read_at INTEGER,
  connected_by_user_id TEXT,
  updated_at INTEGER NOT NULL,
  CHECK ((state_hash IS NULL) = (pkce_verifier IS NULL) AND (state_hash IS NULL) = (state_expires_at IS NULL)),
  CHECK (link_state = 'not_connected' OR credential_ref IS NOT NULL)
);
