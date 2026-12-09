-- The Slack notice of a commerce change that a person proposed in the Portal:
-- the operations channel gets one message for each approved change, and the
-- Portal shows why a notice did not go out. Apply to each bound regional
-- database before the release.
CREATE TABLE commerce_action_notice (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  action_nonce TEXT NOT NULL CHECK (length(action_nonce) > 0),
  state TEXT NOT NULL CHECK (state IN ('sent', 'waiting', 'refused')),
  attempt INTEGER NOT NULL CHECK (attempt > 0),
  reason TEXT,
  message_ts TEXT,
  retry_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (organisation_id, action_nonce),
  CHECK ((state = 'sent') = (message_ts IS NOT NULL)),
  CHECK ((state = 'sent') = (reason IS NULL)),
  CHECK ((state = 'waiting') = (retry_at IS NOT NULL))
) STRICT;
