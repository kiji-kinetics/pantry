-- Regional database patch, data only: no table, index or trigger changes.
-- Touches organisation_capability_policy and access_grant.
--
-- Plan 200: the shop hours, the roster and the shop's day are reads of a page
-- now (FND-12). A person gets them with the role of the page, under
-- portal.pages.read. Their three capabilities have no tool, and the catalogue
-- no longer has them. A policy row or a grant that names a capability outside
-- the catalogue makes the policy snapshot and the Access read of its
-- Organisation fail, so these rows go. Only file grants have dependent rows,
-- so no other table changes. A permission request that names one of the three
-- reads as closed.
--
-- Apply to each deployed REGIONAL database just BEFORE the Worker upload. The
-- new Worker refuses these rows in each policy snapshot, so an agent turn
-- would fail. The Worker before this release refuses only the Access read of
-- an Organisation that lacks a row, until the upload a moment later.
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/plan-200-read-capabilities-drop-d1-patch.sql
-- A second run changes nothing.
DELETE FROM organisation_capability_policy
WHERE capability_id IN (
  'organisation.shop_hours.read',
  'cafe.roster.read',
  'cafe.shop_day.read'
);

DELETE FROM access_grant
WHERE json_extract(target_json, '$.capabilityId') IN (
  'organisation.shop_hours.read',
  'cafe.roster.read',
  'cafe.shop_day.read'
);
