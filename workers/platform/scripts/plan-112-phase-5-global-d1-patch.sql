-- Global database patch: Plan 112 phase 5. The chat rule of a plan may hide
-- an old chat for `hidden_days` before its delete, instead of deleting it
-- at the end of its old days. Apply to each bound global database before the
-- release.
ALTER TABLE plan_chat_retention ADD COLUMN hidden_days INTEGER CHECK (hidden_days IS NULL OR hidden_days BETWEEN 1 AND 3650);
