-- Regional database patch: Plan 112 removes the hidden period of a chat rule
-- (owner, 13 December 2026). Apply to each bound regional database after the
-- release of the Worker that no longer reads the column: the Worker of phase
-- 5 (pantry 4be54e60) selects it in each chat read.
ALTER TABLE portal_conversation DROP COLUMN hidden_at;
