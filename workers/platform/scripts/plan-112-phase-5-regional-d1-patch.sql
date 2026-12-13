-- Regional database patch: Plan 112 phase 5. The daily pass writes when it
-- hid a chat; a hidden chat is in no view until the rule of the plan shows
-- it again. Apply to each bound regional database before the release.
ALTER TABLE portal_conversation ADD COLUMN hidden_at INTEGER;
