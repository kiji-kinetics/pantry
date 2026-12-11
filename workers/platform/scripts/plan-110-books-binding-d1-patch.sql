-- Plan 110 phase 1: the books of an Organisation in the ledger engine. The
-- books live in the Worker pantry-ledger; this row names them. Apply to each
-- bound regional database before the release.
CREATE TABLE books_binding (
  organisation_id TEXT PRIMARY KEY REFERENCES organisation (organisation_id),
  books_id TEXT NOT NULL UNIQUE CHECK (length(books_id) > 0),
  created_at INTEGER NOT NULL,
  created_by_user_id TEXT NOT NULL CHECK (length(created_by_user_id) > 0)
) STRICT;
