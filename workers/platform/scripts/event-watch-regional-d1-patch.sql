-- Regional database patch: the event watches (FND-12).
--   Table event_watch: the events that a private chat waits for.
-- The table is new, and no other table refers to it.
--
-- The new Platform reads it when a device alarm opens or ends, a payment is
-- declined, a robot check ends or a person answers a step. Apply this patch to
-- each deployed REGIONAL database BEFORE the Platform upload:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/event-watch-regional-d1-patch.sql
-- A second run changes nothing.
-- The events that a private chat waits for (FND-12). A row names the event, the
-- record and the turn that asked: the chat or thread of that turn gets the wake.
-- `wakes` counts the wakes of the UTC day `wake_day`. `remembered_events` holds
-- the ids of the last events, so that one event wakes a watch one time. A row
-- holds no text of a person, of a model or of a record.
CREATE TABLE IF NOT EXISTS event_watch (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  watch_id TEXT NOT NULL CHECK (
    length(watch_id) = 36 AND watch_id GLOB 'wch_*'
  ),
  event_kind TEXT NOT NULL CHECK (length(event_kind) BETWEEN 1 AND 100),
  -- Only this record. Null: each record.
  subject_id TEXT CHECK (subject_id IS NULL OR length(subject_id) BETWEEN 1 AND 600),
  person_id TEXT NOT NULL CHECK (length(person_id) BETWEEN 1 AND 200),
  case_id TEXT NOT NULL CHECK (length(case_id) BETWEEN 1 AND 300),
  session_id TEXT NOT NULL,
  turn_id TEXT NOT NULL,
  -- The Connector of a Slack thread. Null: a Portal chat.
  connector_id TEXT,
  -- 1: the first wake ends the watch.
  once INTEGER NOT NULL CHECK (once IN (0, 1)),
  max_per_day INTEGER NOT NULL CHECK (max_per_day BETWEEN 1 AND 10),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
  ended_at INTEGER CHECK (ended_at IS NULL OR ended_at >= 0),
  wake_day TEXT CHECK (wake_day IS NULL OR length(wake_day) = 10),
  wakes INTEGER NOT NULL CHECK (wakes >= 0),
  last_wake_at INTEGER,
  remembered_events TEXT NOT NULL CHECK (json_valid(remembered_events)),
  PRIMARY KEY (organisation_id, watch_id)
) STRICT;
CREATE INDEX IF NOT EXISTS idx_event_watch_running
  ON event_watch (organisation_id, event_kind) WHERE ended_at IS NULL;
