-- Regional database patch: moves the lines of agent_action into activity (FND-12).
--   Table agent_action and its indexes idx_agent_action_case and
--   idx_agent_action_reader: dropped.
--
-- The Worker that runs before the release writes agent_action at each step of
-- an agent. Apply this patch to each deployed REGIONAL database only AFTER the
-- Worker upload, and after operations-regional-d1-patch.sql:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/operations-agent-action-move-regional-d1-patch.sql
-- Until then the agent does not see its actions from before the release.
-- A second run changes nothing: it finds an empty table and drops it.
CREATE TABLE IF NOT EXISTS agent_action (
  organisation_id TEXT, action_id TEXT, case_id TEXT, session_id TEXT,
  turn_id TEXT, call_id TEXT, execution_id TEXT, reader_key TEXT, tool TEXT,
  effect TEXT, status TEXT, ref_kind TEXT, ref_id TEXT, started_at INTEGER,
  settled_at INTEGER
);
INSERT OR IGNORE INTO activity (
  organisation_id, activity_id, caller, reader_key, tool, effect, case_id,
  session_id, turn_id, call_id, execution_id, status, ref_kind, ref_id,
  started_at, settled_at
)
SELECT
  organisation_id, action_id, 'agent', reader_key, tool, effect, case_id,
  session_id, turn_id, call_id, execution_id, status, ref_kind, ref_id,
  started_at, settled_at
FROM agent_action;
DROP TABLE agent_action;
