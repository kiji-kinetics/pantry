-- Global database patch: the passkeys of a person (FND-06).
--   Table user_passkey: the public key of each passkey.
--   Table passkey_ceremony: the one open question for a passkey.
-- Both tables are new and empty, so this patch changes no person.
--
-- The new Platform reads both tables at a strong sign-in. Apply this patch to
-- each deployed GLOBAL database BEFORE the Platform upload:
--   wrangler d1 execute <global database> --env production --remote --file workers/platform/scripts/passkey-global-d1-patch.sql
-- A second run changes nothing.
-- A passkey of a person. Pantry holds the public key only: the private key stays
-- on the phone or the computer of the person. A passkey confirms one decision of
-- level 4 (FND-12) and is no sign-in of its own.
CREATE TABLE IF NOT EXISTS user_passkey (
  credential_id TEXT PRIMARY KEY CHECK (
    length(credential_id) BETWEEN 1 AND 1400
    AND credential_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  user_id TEXT NOT NULL REFERENCES app_user (user_id),
  public_key TEXT NOT NULL CHECK (length(public_key) BETWEEN 1 AND 2000),
  -- The COSE number: -7 is ES256, -257 is RS256.
  algorithm INTEGER NOT NULL CHECK (algorithm IN (-7, -257)),
  sign_count INTEGER NOT NULL CHECK (sign_count >= 0),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  transports_json TEXT NOT NULL CHECK (
    json_valid(transports_json) AND json_type(transports_json) = 'array'
  ),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  last_used_at INTEGER CHECK (last_used_at IS NULL OR last_used_at >= created_at)
) STRICT;
CREATE INDEX IF NOT EXISTS idx_user_passkey_user ON user_passkey (user_id);
-- The question that one passkey answers one time. A person has at most one open
-- question of each purpose, so a new one replaces the old one and the table
-- needs no clean-up. `binding_json` names the exact card of an approval.
CREATE TABLE IF NOT EXISTS passkey_ceremony (
  user_id TEXT NOT NULL REFERENCES app_user (user_id),
  purpose TEXT NOT NULL CHECK (purpose IN ('set_up', 'approve')),
  control_session_id TEXT NOT NULL,
  challenge TEXT NOT NULL CHECK (length(challenge) BETWEEN 20 AND 100),
  binding_json TEXT CHECK (binding_json IS NULL OR json_valid(binding_json)),
  expires_at INTEGER NOT NULL CHECK (expires_at > 0),
  PRIMARY KEY (user_id, purpose),
  CHECK ((purpose = 'approve') = (binding_json IS NOT NULL))
) STRICT;
