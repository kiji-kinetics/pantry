-- Regional database patch: Plan 112 phase 4. Kiji staff move an
-- Organisation to another plan: the regional row, the record, keeps the time
-- of the move and the staff member. Cold chats: the daily pass writes the
-- history of a chat with no message for 60 days to the archive bucket and
-- removes the Actors of the chat; the new table names the history that the
-- next turn of the chat inherits. Apply to each bound regional database
-- before the release.
ALTER TABLE organisation ADD COLUMN plan_changed_at INTEGER;
ALTER TABLE organisation ADD COLUMN plan_changed_by_user_id TEXT;
CREATE TABLE IF NOT EXISTS portal_chat_cold_history (
  organisation_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  -- The Case that inherits the history, and its Actor address.
  case_id TEXT NOT NULL,
  actor_identity TEXT NOT NULL,
  -- The Case whose Actors the move removes.
  source_case_id TEXT NOT NULL,
  expected_revision INTEGER NOT NULL CHECK (expected_revision >= 1),
  status TEXT NOT NULL CHECK (status IN ('preparing', 'erasing', 'cold', 'failed')),
  object_key TEXT,
  digest TEXT,
  -- The files that the history names, which the file collection keeps.
  attachment_keys_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(attachment_keys_json)),
  -- The Sessions of the old Case and their archive objects, while they go.
  cleanup_json TEXT NOT NULL DEFAULT 'null' CHECK (json_valid(cleanup_json)),
  created_at INTEGER NOT NULL CHECK (created_at > 0),
  CHECK (status NOT IN ('erasing', 'cold') OR (object_key IS NOT NULL AND digest IS NOT NULL)),
  PRIMARY KEY (organisation_id, case_id),
  FOREIGN KEY (organisation_id, conversation_id) REFERENCES portal_conversation (organisation_id, conversation_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_portal_chat_cold_history_conversation ON portal_chat_cold_history (organisation_id, conversation_id);
