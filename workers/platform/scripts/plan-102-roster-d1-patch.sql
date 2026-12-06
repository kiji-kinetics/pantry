-- Plan 102 phase 2: the staff roster of the café.
-- Apply ONE time to each deployed REGIONAL database before the release that
-- reads it:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/plan-102-roster-d1-patch.sql
-- Adds the table staff_person (a person of the roster), the table
-- staff_shift (the shift of one person on one date) and the index
-- staff_shift_date. It changes no other table and copies no data.
-- Do not apply it a second time: the second run finds the tables.
-- Plan 102 phase 2: a person of the café's staff roster. A person is not a
-- member: most staff have no Portal account. member_user_id links a member,
-- for a later "my shifts" view; no page sets it yet. An archived person gets
-- no new shift. The roster stores no wage (decision D6).
CREATE TABLE staff_person (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  staff_person_id TEXT NOT NULL CHECK (staff_person_id GLOB 'staff_*' AND length(staff_person_id) = 42),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  role TEXT NOT NULL CHECK (length(role) <= 40),
  member_user_id TEXT,
  archived_at INTEGER CHECK (archived_at IS NULL OR archived_at >= 0),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_by_user_id TEXT,
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0),
  PRIMARY KEY (organisation_id, staff_person_id)
);
-- Plan 102 phase 2: the shift of one person on one date, in minutes of the
-- day in the time zone of the shop. A person has at most one shift on a date,
-- and a shift ends by 24:00, so no shift crosses midnight.
CREATE TABLE staff_shift (
  organisation_id TEXT NOT NULL,
  staff_person_id TEXT NOT NULL,
  date TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  starts_at_minute INTEGER NOT NULL CHECK (starts_at_minute BETWEEN 0 AND 1439),
  ends_at_minute INTEGER NOT NULL CHECK (ends_at_minute BETWEEN 1 AND 1440),
  updated_by_user_id TEXT,
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0),
  PRIMARY KEY (organisation_id, staff_person_id, date),
  FOREIGN KEY (organisation_id, staff_person_id) REFERENCES staff_person (organisation_id, staff_person_id),
  CHECK (starts_at_minute < ends_at_minute)
);
CREATE INDEX staff_shift_date ON staff_shift (organisation_id, date);
