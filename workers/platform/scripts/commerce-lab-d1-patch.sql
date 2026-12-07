-- Refactor 19, step 1: the commerce lab is removed. No Worker version after
-- this change reads or writes its two regional tables.
--   Table commerce_lab_run, with its index idx_commerce_lab_run_organisation_time: dropped.
--   Table commerce_lab_organisation: dropped.
-- Apply to each deployed REGIONAL database with the release, after the deploy
-- (the old Worker version still names the tables):
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/commerce-lab-d1-patch.sql
-- A second run changes nothing.
DROP INDEX IF EXISTS idx_commerce_lab_run_organisation_time;
DROP TABLE IF EXISTS commerce_lab_run;
DROP TABLE IF EXISTS commerce_lab_organisation;
