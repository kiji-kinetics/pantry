-- Global database patch: Plan 112 removes the hidden period of a chat rule
-- (owner, 13 December 2026). Apply to each bound global database after the
-- release of the Worker that no longer reads the column: the Worker of phase
-- 5 (pantry 4be54e60) selects it.
ALTER TABLE plan_chat_retention DROP COLUMN hidden_days;
