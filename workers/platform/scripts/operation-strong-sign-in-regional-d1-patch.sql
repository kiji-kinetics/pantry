-- Regional database patch: a strong sign-in decides an operation of level 4
-- (FND-12). The table `operation_decision` gets the role `owner`, the factors
-- `passkey` and `google`, and the column `sign_in_json`. SQLite cannot alter a
-- CHECK constraint in place, so the table is rebuilt and all rows copied. No
-- other table holds a foreign key to it.
--
-- The Worker that runs before the release works with the new table. Apply this
-- patch to each deployed REGIONAL database BEFORE the Platform upload:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/operation-strong-sign-in-regional-d1-patch.sql
-- A remote file runs as one unit. A second run stops at its first statement and
-- changes nothing.
ALTER TABLE operation_decision ADD COLUMN sign_in_json TEXT;
CREATE TABLE operation_decision_next (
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
  role TEXT NOT NULL CHECK (role IN ('operator', 'admin', 'owner')),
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
    decided_factor IS NULL
    OR decided_factor IN ('card', 'phrase', 'passkey', 'google')
  ),
  -- The strong sign-in of a level 4 step: who proved it, and for which card.
  sign_in_json TEXT CHECK (sign_in_json IS NULL OR json_valid(sign_in_json)),
  -- The shared screen that answered. Null: a person on their own device.
  decided_screen_id TEXT,
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
  decided_at INTEGER CHECK (decided_at IS NULL OR decided_at >= created_at),
  PRIMARY KEY (organisation_id, decision_id),
  CHECK ((state = 'waiting') = (decided_at IS NULL)),
  CHECK ((decided_at IS NULL) = (decided_by_user_id IS NULL)),
  CHECK ((decided_at IS NULL) = (decided_factor IS NULL)),
  CHECK (
    (sign_in_json IS NOT NULL) = (ifnull(decided_factor, '') IN ('passkey', 'google'))
  ),
  CHECK (
    level < 4 OR state IN ('waiting', 'denied') OR sign_in_json IS NOT NULL
  )
) STRICT;
INSERT INTO operation_decision_next (
  organisation_id, decision_id, operation, input_json,
  input_digest, facts_json, digest, level,
  reason, requested_by_person_id, flow_json, asker_person_id,
  role, case_id, activity_id, state,
  refusal_code, decided_by_user_id, decided_factor, sign_in_json, decided_screen_id,
  created_at, expires_at, decided_at
)
SELECT
  organisation_id, decision_id, operation, input_json,
  input_digest, facts_json, digest, level,
  reason, requested_by_person_id, flow_json, asker_person_id,
  role, case_id, activity_id, state,
  refusal_code, decided_by_user_id, decided_factor, sign_in_json, decided_screen_id,
  created_at, expires_at, decided_at
  FROM operation_decision;
DROP TABLE operation_decision;
ALTER TABLE operation_decision_next RENAME TO operation_decision;
CREATE INDEX idx_operation_decision_waiting
  ON operation_decision (organisation_id, expires_at) WHERE state = 'waiting';
CREATE INDEX idx_operation_decision_case
  ON operation_decision (organisation_id, case_id, created_at)
  WHERE case_id IS NOT NULL;
