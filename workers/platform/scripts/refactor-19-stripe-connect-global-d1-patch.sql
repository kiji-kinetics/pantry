-- Global database patch, data only: no table, index or trigger changes.
-- Refactor 19, step 9: Stripe Connect is no longer a payment provider of a
-- shop, so its two provider_manifest rows go, as in the baseline. The CHECK
-- list of provider_manifest keeps 'stripe': a table rebuild would break the
-- Worker that runs during the release.
--
-- Apply to the deployed GLOBAL database before the Worker upload:
--   wrangler d1 execute <global database> --env production --remote --file workers/platform/scripts/refactor-19-stripe-connect-global-d1-patch.sql
-- A second run changes nothing.
DELETE FROM provider_manifest WHERE provider = 'stripe';
