-- Regional database patch: the activity line of an operation on a private
-- record, such as a chat, has no role that may read it (FND-12). The rule of
-- `activity` that asked for a role in each such line goes. SQLite cannot alter
-- a CHECK constraint in place, so the table is rebuilt and all rows copied. No
-- other table holds a foreign key to it.
--
-- The Worker that runs before the release works with the new table. Apply this
-- patch to each deployed REGIONAL database BEFORE the Platform upload:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/private-record-activity-regional-d1-patch.sql
-- A remote file runs as one unit. A second run copies the same rows again and
-- changes no value.
CREATE TABLE activity_next (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  activity_id TEXT NOT NULL CHECK (
    length(activity_id) = 36 AND activity_id GLOB 'act_*'
  ),
  caller TEXT NOT NULL CHECK (caller IN ('page', 'voice', 'agent', 'workflow')),
  -- The person who acts, or for whom the agent acts.
  person_id TEXT CHECK (person_id IS NULL OR length(person_id) BETWEEN 1 AND 200),
  -- The name of the shared screen that acted. The person is the one who paired it.
  screen_name TEXT CHECK (
    screen_name IS NULL OR length(screen_name) BETWEEN 1 AND 80
  ),
  reader_key TEXT NOT NULL CHECK (length(reader_key) BETWEEN 1 AND 600),
  -- The lowest role that may read the line. Null: only the reader of the key.
  read_role TEXT CHECK (
    read_role IS NULL OR read_role IN ('viewer', 'operator', 'admin', 'owner')
  ),
  operation TEXT CHECK (operation IS NULL OR length(operation) BETWEEN 1 AND 200),
  tool TEXT CHECK (tool IS NULL OR length(tool) BETWEEN 1 AND 200),
  effect TEXT CHECK (
    effect IS NULL
    OR effect IN ('receipt', 'proposal', 'draft', 'scheduled', 'surface')
  ),
  subject_type TEXT CHECK (
    subject_type IS NULL OR length(subject_type) BETWEEN 1 AND 100
  ),
  subject_id TEXT CHECK (subject_id IS NULL OR length(subject_id) BETWEEN 1 AND 600),
  case_id TEXT CHECK (case_id IS NULL OR length(case_id) BETWEEN 1 AND 300),
  session_id TEXT,
  turn_id TEXT,
  call_id TEXT,
  -- The Code Mode execution of a call that a script made.
  execution_id TEXT,
  -- `unknown`: the step started and no outcome is recorded.
  status TEXT NOT NULL CHECK (status IN ('unknown', 'done', 'staged', 'failed')),
  ref_kind TEXT CHECK (
    ref_kind IS NULL OR ref_kind IN (
      'receipt', 'commerce_action', 'draft', 'proposal', 'job', 'effect',
      'decision'
    )
  ),
  ref_id TEXT CHECK (ref_id IS NULL OR length(ref_id) BETWEEN 1 AND 600),
  started_at INTEGER NOT NULL CHECK (started_at >= 0),
  settled_at INTEGER CHECK (settled_at IS NULL OR settled_at >= started_at),
  PRIMARY KEY (organisation_id, activity_id),
  CHECK ((ref_kind IS NULL) = (ref_id IS NULL)),
  CHECK ((operation IS NULL) <> (tool IS NULL)),
  CHECK ((tool IS NULL) = (effect IS NULL)),
  CHECK ((operation IS NULL) = (subject_type IS NULL)),
  CHECK (operation IS NOT NULL OR read_role IS NULL)
) STRICT;
INSERT INTO activity_next (
  organisation_id, activity_id, caller, person_id, screen_name, reader_key,
  read_role, operation, tool, effect, subject_type,
  subject_id, case_id, session_id, turn_id, call_id,
  execution_id, status, ref_kind, ref_id, started_at,
  settled_at
)
SELECT
  organisation_id, activity_id, caller, person_id, screen_name, reader_key,
  read_role, operation, tool, effect, subject_type,
  subject_id, case_id, session_id, turn_id, call_id,
  execution_id, status, ref_kind, ref_id, started_at,
  settled_at
  FROM activity;
DROP TABLE activity;
ALTER TABLE activity_next RENAME TO activity;
CREATE INDEX idx_activity_time ON activity (organisation_id, started_at);
CREATE INDEX idx_activity_case ON activity (organisation_id, case_id, started_at)
  WHERE case_id IS NOT NULL;
CREATE INDEX idx_activity_reader
  ON activity (organisation_id, reader_key, started_at);
CREATE INDEX idx_activity_subject
  ON activity (organisation_id, subject_type, subject_id, started_at)
  WHERE subject_type IS NOT NULL;
