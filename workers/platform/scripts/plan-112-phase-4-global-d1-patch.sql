-- Global database patch: Plan 112 phase 4. The directory copy of each
-- Organisation row keeps the time of its last plan move and the staff member,
-- as the regional row does; the chat rule of the new plan reads the time for
-- its notice. Apply to each bound global database before the release.
ALTER TABLE organisation ADD COLUMN plan_changed_at INTEGER;
ALTER TABLE organisation ADD COLUMN plan_changed_by_user_id TEXT;
