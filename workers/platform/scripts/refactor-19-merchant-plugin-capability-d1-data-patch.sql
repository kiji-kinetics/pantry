-- Regional database patch, data only: no table, index or trigger changes.
-- Touches organisation_capability_policy and access_grant.
--
-- Refactor 19 step 6 removes the merchant plugins that agents wrote at run
-- time, with the capability `commerce.plugin.install`. A policy row or a grant
-- that names a capability outside the catalogue makes the policy snapshot and
-- the Access read of its Organisation fail, so the rows of the capability go.
--
-- Apply to each deployed REGIONAL database just BEFORE the Worker upload. The
-- new Worker refuses these rows in each policy snapshot. The Worker before
-- this release refuses only the Access read of an Organisation that lacks a
-- row, until the upload a moment later.
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/refactor-19-merchant-plugin-capability-d1-data-patch.sql
-- A second run changes nothing.
DELETE FROM organisation_capability_policy
WHERE capability_id = 'commerce.plugin.install';

DELETE FROM access_grant
WHERE json_extract(target_json, '$.capabilityId') = 'commerce.plugin.install';
