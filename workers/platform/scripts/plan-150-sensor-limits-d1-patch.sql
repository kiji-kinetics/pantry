-- Regional database patch: Plan 150, Phase 5. A person sets the limits of a
-- sensor on the Devices page, and Pantry sends them to the sensor's gateway.
--   Table device_enrollment: three new columns. limits_json holds the limits
--   on record (NULL: none), limits_at the time of the last change, and
--   limits_in_force_at the time at which the gateway reported these limits.
-- Each column is nullable, so no row changes.
--
-- The Platform before this release does not read these columns. The new
-- Platform reads them in each device read, so apply this patch to each
-- deployed REGIONAL database BEFORE the Platform upload:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/plan-150-sensor-limits-d1-patch.sql
-- Run it one time. A second run stops at the first statement, because the
-- column exists, and it changes nothing.
ALTER TABLE device_enrollment
  ADD COLUMN limits_json TEXT CHECK (limits_json IS NULL OR json_valid(limits_json));

ALTER TABLE device_enrollment ADD COLUMN limits_at INTEGER;

ALTER TABLE device_enrollment ADD COLUMN limits_in_force_at INTEGER;
