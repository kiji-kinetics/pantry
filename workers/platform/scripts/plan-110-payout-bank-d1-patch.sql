-- Plan 110 (Gemini fix): the bank account that a payment provider pays into.
-- Apply to each bound regional database before the release of pantry.
CREATE TABLE books_payout_bank (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  provider TEXT NOT NULL CHECK (length(provider) > 0),
  sub_account_code TEXT NOT NULL CHECK (length(sub_account_code) > 0),
  set_at INTEGER NOT NULL,
  set_by_user_id TEXT NOT NULL CHECK (length(set_by_user_id) > 0),
  PRIMARY KEY (organisation_id, provider)
) STRICT;
