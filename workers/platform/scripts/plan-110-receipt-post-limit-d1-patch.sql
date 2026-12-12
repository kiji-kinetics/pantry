-- Plan 110 phase 5: the limit under which a receipt that a member adds posts
-- by itself (D4), on the books_binding row of an Organisation. Each row keeps
-- the default of the plan, 10,000 yen. Apply to each bound regional database
-- before the release.
ALTER TABLE books_binding ADD COLUMN receipt_post_limit INTEGER NOT NULL DEFAULT 10000
  CHECK (receipt_post_limit BETWEEN 0 AND 10000);
