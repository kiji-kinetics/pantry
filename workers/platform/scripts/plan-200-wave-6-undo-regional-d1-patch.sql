-- Regional database patch: an undo that waits for a yes (FND-12).
--   Table operation_decision: undoes, the key of the change that a step takes
--   back, and the index idx_operation_decision_undoes.
-- The column is null for each row that exists. Apply this patch to each
-- deployed REGIONAL database BEFORE the Platform upload: the new Platform writes
-- and reads the column. The Platform before this release works with both forms.
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/plan-200-wave-6-undo-regional-d1-patch.sql
-- A second run stops at the first line with "duplicate column name" and changes
-- nothing.
ALTER TABLE operation_decision ADD COLUMN undoes TEXT CHECK (
  undoes IS NULL OR length(undoes) BETWEEN 1 AND 400
);
CREATE INDEX idx_operation_decision_undoes
  ON operation_decision (organisation_id, undoes)
  WHERE undoes IS NOT NULL;
