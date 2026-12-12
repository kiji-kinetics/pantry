-- Regional database patch: Plan 112. The daily step reads the chats of an
-- Organisation by the time of their last message, and removes a delete
-- receipt 90 days after the delete. A receipt of an earlier delete counts
-- from the time of this patch. Apply to each bound regional database before
-- the release.
CREATE INDEX IF NOT EXISTS idx_portal_conversation_last_activity
  ON portal_conversation (organisation_id, last_activity_at);
ALTER TABLE portal_chat_deletion ADD COLUMN deleted_at INTEGER;
UPDATE portal_chat_deletion SET deleted_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE status = 'deleted' AND deleted_at IS NULL;
