-- Global database patch: Plan 112. The chat periods of each plan, which
-- Kiji staff set through the operator route. A plan with no row keeps each
-- chat, so this patch changes no chat. Apply to the global database (DB)
-- before the release.
CREATE TABLE IF NOT EXISTS plan_chat_retention (
  plan_id TEXT PRIMARY KEY,
  list_days INTEGER NOT NULL CHECK (list_days BETWEEN 1 AND 3650),
  old_days INTEGER NOT NULL CHECK (old_days BETWEEN 7 AND 3650),
  changed_at INTEGER NOT NULL CHECK (changed_at > 0),
  changed_by_user_id TEXT NOT NULL REFERENCES app_user (user_id)
) STRICT;
