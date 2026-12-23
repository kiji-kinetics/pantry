-- Regional database patch: the activity and the decisions of operations (FND-12).
--   Table activity: one line for each change that a person or an agent asked for.
--   Table operation_decision: the operations that wait for a person.
--   Table voice_confirmation: a phrase can confirm the card of an operation.
-- The first two tables are new, and no other table refers to them. The table
-- activity takes the place of agent_action. The Worker that runs before the
-- release still writes agent_action, so this patch leaves it:
-- operations-agent-action-move-regional-d1-patch.sql moves its lines and drops
-- it after the upload.
--
-- The new Platform writes both tables and reads activity at each step of a
-- Portal chat. Apply this patch to each deployed REGIONAL database BEFORE the
-- Platform upload:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/operations-regional-d1-patch.sql
-- A second run changes nothing.
-- The activity of an Organisation (FND-12): one line for each change that a
-- person, an agent or a workflow asked for: an operation, or an agent tool
-- call that is not a read. A line holds names of the operation list and the
-- tool list, a status, ids and times. It holds no text of a person, of a model
-- or of a record. `reader_key` is the context reader of the authority that
-- asked. `read_role` is the lowest role that may read the record of an
-- operation, and so its line; a tool call has none.
CREATE TABLE IF NOT EXISTS activity (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  activity_id TEXT NOT NULL CHECK (
    length(activity_id) = 36 AND activity_id GLOB 'act_*'
  ),
  caller TEXT NOT NULL CHECK (caller IN ('page', 'voice', 'agent', 'workflow')),
  -- The person who acts, or for whom the agent acts.
  person_id TEXT CHECK (person_id IS NULL OR length(person_id) BETWEEN 1 AND 200),
  reader_key TEXT NOT NULL CHECK (length(reader_key) BETWEEN 1 AND 600),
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
  CHECK ((operation IS NULL) = (read_role IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS idx_activity_time ON activity (organisation_id, started_at);
CREATE INDEX IF NOT EXISTS idx_activity_case ON activity (organisation_id, case_id, started_at)
  WHERE case_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_activity_reader
  ON activity (organisation_id, reader_key, started_at);
CREATE INDEX IF NOT EXISTS idx_activity_subject
  ON activity (organisation_id, subject_type, subject_id, started_at)
  WHERE subject_type IS NOT NULL;
-- The operations that wait for a person (FND-12). A row freezes the input: an
-- allow runs that exact input. `facts_json` holds what the card shows. Nobody
-- writes an expiry: a read compares the time.
CREATE TABLE IF NOT EXISTS operation_decision (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  decision_id TEXT NOT NULL CHECK (
    length(decision_id) = 36 AND decision_id GLOB 'dec_*'
  ),
  operation TEXT NOT NULL CHECK (length(operation) BETWEEN 1 AND 200),
  input_json TEXT NOT NULL CHECK (json_valid(input_json)),
  input_digest TEXT NOT NULL CHECK (
    length(input_digest) = 64 AND input_digest NOT GLOB '*[^0-9a-f]*'
  ),
  facts_json TEXT NOT NULL CHECK (json_valid(facts_json)),
  -- The digest of the operation, the input and the facts: the exact card.
  digest TEXT NOT NULL CHECK (
    length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'
  ),
  level INTEGER NOT NULL CHECK (level BETWEEN 1 AND 4),
  reason TEXT NOT NULL CHECK (reason IN ('level', 'policy', 'flow')),
  -- For whom the step was asked. Null: a run with no person.
  requested_by_person_id TEXT,
  -- The authority and the flow label of the turn that asked (FND-07), for the
  -- check after an allow. Null: no turn of an agent asked.
  flow_json TEXT CHECK (flow_json IS NULL OR json_valid(flow_json)),
  -- Only this person decides. Null: each person with the role.
  asker_person_id TEXT,
  role TEXT NOT NULL CHECK (role IN ('operator', 'admin')),
  case_id TEXT CHECK (case_id IS NULL OR length(case_id) BETWEEN 1 AND 300),
  activity_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (
    state IN ('waiting', 'allowed', 'denied', 'done', 'refused', 'unknown')
  ),
  refusal_code TEXT CHECK (
    refusal_code IS NULL OR length(refusal_code) BETWEEN 1 AND 100
  ),
  decided_by_user_id TEXT,
  decided_factor TEXT CHECK (
    decided_factor IS NULL OR decided_factor IN ('card', 'phrase')
  ),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
  decided_at INTEGER CHECK (decided_at IS NULL OR decided_at >= created_at),
  PRIMARY KEY (organisation_id, decision_id),
  CHECK ((state = 'waiting') = (decided_at IS NULL)),
  CHECK ((decided_at IS NULL) = (decided_by_user_id IS NULL)),
  CHECK ((decided_at IS NULL) = (decided_factor IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS idx_operation_decision_waiting
  ON operation_decision (organisation_id, expires_at) WHERE state = 'waiting';
CREATE INDEX IF NOT EXISTS idx_operation_decision_case
  ON operation_decision (organisation_id, case_id, created_at)
  WHERE case_id IS NOT NULL;
-- SQLite cannot change a CHECK, so the table is copied. Each row lives for 30
-- minutes, and no other table refers to it.
DROP TABLE IF EXISTS voice_confirmation_next;
CREATE TABLE voice_confirmation_next (
  confirmation_id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('configuration_draft', 'slack_draft', 'email_draft', 'operation')),
  target_id TEXT NOT NULL,
  phrase TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'matched', 'spent')),
  refused_attempts INTEGER NOT NULL DEFAULT 0 CHECK (refused_attempts >= 0),
  transcription_path TEXT CHECK (transcription_path IN ('shop_mac', 'workers_ai')),
  transcription_engine TEXT,
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  expires_at INTEGER NOT NULL CHECK (expires_at >= 0),
  matched_at INTEGER,
  CHECK ((state = 'matched') = (matched_at IS NOT NULL)),
  CHECK ((state = 'matched') = (transcription_path IS NOT NULL))
);
INSERT INTO voice_confirmation_next SELECT * FROM voice_confirmation;
DROP TABLE voice_confirmation;
ALTER TABLE voice_confirmation_next RENAME TO voice_confirmation;
CREATE INDEX voice_confirmation_member
  ON voice_confirmation (organisation_id, user_id, conversation_id, state);
