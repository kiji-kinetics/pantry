-- Plan 110 phase 7: the holder of a card and the one-time question of Sous
-- Chef for a missing receipt. Apply to each bound regional database before
-- the release of pantry.
CREATE TABLE books_card_holder (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  sub_account_code TEXT NOT NULL CHECK (length(sub_account_code) > 0),
  user_id TEXT NOT NULL CHECK (length(user_id) > 0),
  set_at INTEGER NOT NULL,
  set_by_user_id TEXT NOT NULL CHECK (length(set_by_user_id) > 0),
  PRIMARY KEY (organisation_id, sub_account_code)
) STRICT;
CREATE TABLE books_receipt_ask (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  line_id TEXT NOT NULL CHECK (length(line_id) > 0),
  asked_user_id TEXT CHECK (asked_user_id IS NULL OR length(asked_user_id) > 0),
  channel TEXT NOT NULL CHECK (channel IN ('direct_message', 'operations')),
  asked_at INTEGER NOT NULL,
  PRIMARY KEY (organisation_id, line_id)
) STRICT;
