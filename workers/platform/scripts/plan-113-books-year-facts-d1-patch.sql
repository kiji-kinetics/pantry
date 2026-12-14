-- Plan 113 phase 4: the facts of a business year that a person types for the
-- tax returns of the shop (the interim tax, the business class). Books owns
-- the table. Apply to each bound regional database before the release.
CREATE TABLE books_year_facts (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  year TEXT NOT NULL CHECK (length(year) = 7),
  facts TEXT NOT NULL CHECK (json_valid(facts)),
  updated_at INTEGER NOT NULL,
  updated_by_user_id TEXT NOT NULL CHECK (length(updated_by_user_id) > 0),
  PRIMARY KEY (organisation_id, year)
) STRICT;
