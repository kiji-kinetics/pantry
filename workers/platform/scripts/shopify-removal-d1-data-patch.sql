-- Regional database patch, data only: no table, index or trigger changes.
-- Touches organisation_capability_policy, access_grant, cue_subscription,
-- cue_binding, commerce_capability_activation and organisation_commerce_system.
--
-- Refactor 19, step 2 removed Shopify. The capability catalogue no longer has
-- `shopify.order.cancel`: a policy row or a grant that names a capability
-- outside the catalogue makes the policy snapshot and the Access read of its
-- Organisation fail, so those rows go. The cue engine no longer reads the
-- source `shopify`, and the commerce system is the built-in engine only, so
-- the Shopify cue subscriptions, cue bindings, capability activations and
-- commerce system selections go too. The columns and CHECK lists that still
-- name Shopify stay until the schema step of Refactor 19.
--
-- Production on 2026-12-07 had no Shopify integration account or connection,
-- so no account row needs a cleanup. If a database has one, disconnect it in
-- the Portal of the release before this one.
--
-- Apply to each deployed REGIONAL database just BEFORE the Worker upload. The
-- Worker before this release reads these rows only for a Shopify system,
-- which no Organisation uses.
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/shopify-removal-d1-data-patch.sql
-- A second run changes nothing.
DELETE FROM organisation_capability_policy
WHERE capability_id = 'shopify.order.cancel';

DELETE FROM access_grant
WHERE json_extract(target_json, '$.capabilityId') = 'shopify.order.cancel';

DELETE FROM cue_subscription WHERE source = 'shopify';

DELETE FROM cue_binding WHERE cue_source = 'shopify';

DELETE FROM commerce_capability_activation WHERE authority_kind = 'shopify';

DELETE FROM organisation_commerce_system WHERE system_kind = 'shopify';
