-- Regional database patch: Plan 102, split shifts. A person can have two
-- shifts on one date, so a shift is the row of its start.
--   Table staff_shift: the primary key gets starts_at_minute:
--   (organisation_id, staff_person_id, date, starts_at_minute). SQLite cannot
--   change a primary key in place, so the table is rebuilt: a new table, a
--   copy of every row, a drop of the old table and a rename.
--   Index staff_shift_date: made again, unchanged.
-- No table refers to staff_shift. Each stored row keeps its values: the old
-- key allowed one shift for a person on a date, so no two rows meet.
--
-- The Platform of this release names the new key in its ON CONFLICT clause,
-- so a save of a shift fails until the patch runs. Apply to each deployed
-- REGIONAL database BEFORE the Platform upload; the Platform before this
-- release reads the new table, and its save of a changed shift fails until
-- the upload:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/plan-102-split-shift-regional-d1-patch.sql
-- A remote file runs as one unit. A second run copies the same rows again
-- into the same table.
DROP TABLE IF EXISTS staff_shift_next;
CREATE TABLE staff_shift_next (
  organisation_id TEXT NOT NULL,
  staff_person_id TEXT NOT NULL,
  date TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  starts_at_minute INTEGER NOT NULL CHECK (starts_at_minute BETWEEN 0 AND 1439),
  ends_at_minute INTEGER NOT NULL CHECK (ends_at_minute BETWEEN 1 AND 1440),
  updated_by_user_id TEXT,
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0),
  PRIMARY KEY (organisation_id, staff_person_id, date, starts_at_minute),
  FOREIGN KEY (organisation_id, staff_person_id) REFERENCES staff_person (organisation_id, staff_person_id),
  CHECK (starts_at_minute < ends_at_minute)
);
INSERT INTO staff_shift_next (
  organisation_id, staff_person_id, date, starts_at_minute, ends_at_minute,
  updated_by_user_id, updated_at
)
SELECT organisation_id, staff_person_id, date, starts_at_minute,
       ends_at_minute, updated_by_user_id, updated_at
  FROM staff_shift;
DROP TABLE staff_shift;
ALTER TABLE staff_shift_next RENAME TO staff_shift;
CREATE INDEX staff_shift_date ON staff_shift (organisation_id, date);
