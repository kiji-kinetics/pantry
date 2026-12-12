-- Plan 110 phase 4: the owner's answer that lets the purge of an archived
-- Organisation erase books that are set up: `downloaded` or `kept_elsewhere`,
-- with its time and its person. Each row starts with no answer, so the purge
-- of set-up books waits, as before. Apply to each bound regional database
-- before the release.
ALTER TABLE books_binding ADD COLUMN archive_release TEXT
  CHECK (archive_release IN ('downloaded', 'kept_elsewhere'));
ALTER TABLE books_binding ADD COLUMN archive_released_at INTEGER;
ALTER TABLE books_binding ADD COLUMN archive_released_by_user_id TEXT;
