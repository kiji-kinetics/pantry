-- Regional database patch: the record of the agent's own actions (FND-09).
--   Table agent_action: one line for each agent tool call that is not a read.
--   Indexes idx_agent_action_case and idx_agent_action_reader.
-- The table is new and no other table refers to it.
--
-- The new Platform writes a line at each such call and reads the table at
-- each step of a Portal chat. Apply this patch to each deployed REGIONAL
-- database BEFORE the Platform upload:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/agent-action-record-regional-d1-patch.sql
-- A second run changes nothing.
CREATE TABLE IF NOT EXISTS agent_action (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  action_id TEXT NOT NULL CHECK (
    length(action_id) = 36 AND action_id GLOB 'act_*'
  ),
  case_id TEXT NOT NULL CHECK (length(case_id) BETWEEN 1 AND 300),
  session_id TEXT NOT NULL,
  turn_id TEXT NOT NULL,
  call_id TEXT NOT NULL,
  execution_id TEXT,
  reader_key TEXT NOT NULL CHECK (length(reader_key) BETWEEN 1 AND 600),
  tool TEXT NOT NULL CHECK (length(tool) BETWEEN 1 AND 200),
  effect TEXT NOT NULL CHECK (
    effect IN ('receipt', 'proposal', 'draft', 'scheduled', 'surface')
  ),
  status TEXT NOT NULL CHECK (status IN ('unknown', 'done', 'staged', 'failed')),
  ref_kind TEXT CHECK (
    ref_kind IS NULL
    OR ref_kind IN ('receipt', 'commerce_action', 'draft', 'proposal', 'job', 'effect')
  ),
  ref_id TEXT CHECK (ref_id IS NULL OR length(ref_id) BETWEEN 1 AND 600),
  started_at INTEGER NOT NULL CHECK (started_at >= 0),
  settled_at INTEGER CHECK (settled_at IS NULL OR settled_at >= started_at),
  PRIMARY KEY (organisation_id, action_id),
  CHECK ((ref_kind IS NULL) = (ref_id IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS idx_agent_action_case
  ON agent_action (organisation_id, case_id, started_at);
CREATE INDEX IF NOT EXISTS idx_agent_action_reader
  ON agent_action (organisation_id, reader_key, started_at);
