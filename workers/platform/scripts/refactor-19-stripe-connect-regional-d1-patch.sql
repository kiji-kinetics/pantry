-- Regional database patch, data only: no table, index or trigger changes.
-- Refactor 19, step 9: Stripe Connect is no longer a payment provider of a
-- shop. The new Worker parses no `stripe` integration account, connection,
-- attempt or cue subscription, so the stored rows of Stripe go: the rows below
-- each Stripe account first, then the accounts, then their connections. Audit
-- rows (tool_call, cue_log) keep their row and lose the link to the account.
-- The CHECK lists of the provider columns keep 'stripe': a table rebuild would
-- break the Worker that runs during the release. Stripe Billing of Pantry's
-- own subscriptions (organisation_billing_account) does not change.
--
-- Apply to each deployed REGIONAL database just BEFORE the Worker upload:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/refactor-19-stripe-connect-regional-d1-patch.sql
-- A second run changes nothing.
DELETE FROM cue_subscription WHERE source = 'stripe';

DELETE FROM cue_log WHERE source = 'stripe';

-- Rows that name the provider.
DELETE FROM credential_ref WHERE provider IN ('stripe');

DELETE FROM onboarding_support_reference WHERE provider IN ('stripe');

DELETE FROM provider_account_tombstone WHERE provider IN ('stripe');

-- Rows below an account of the provider. Audit rows keep their row and
-- lose the link.
UPDATE tool_call SET integration_account_id = NULL
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'));

UPDATE cue_log SET integration_account_id = NULL
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'));

DELETE FROM thread_binding
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'));

DELETE FROM surface_installation
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'));

DELETE FROM organisation_communication_destination
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'));

DELETE FROM provider_webhook
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'));

DELETE FROM provider_manifest_observation
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'));

DELETE FROM thread_file_watch
WHERE provider IN ('stripe') OR integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'));

DELETE FROM file_projection_outbox
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'))
   OR grant_id IN (SELECT grant_id FROM access_grant WHERE json_extract(target_json, '$.integrationAccountId') IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe')));

DELETE FROM file_grant_admission
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'))
   OR grant_id IN (SELECT grant_id FROM access_grant WHERE json_extract(target_json, '$.integrationAccountId') IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe')));

DELETE FROM file_grant_sync
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'))
   OR grant_id IN (SELECT grant_id FROM access_grant WHERE json_extract(target_json, '$.integrationAccountId') IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe')));

DELETE FROM file_resource_source
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'));

DELETE FROM file_provider_cursor
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'));

DELETE FROM file_extraction_budget
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'));

DELETE FROM access_grant
WHERE json_extract(target_json, '$.integrationAccountId') IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'));

DELETE FROM provider_discovered_resource
WHERE snapshot_revision IN (SELECT snapshot_revision FROM provider_resource_snapshot WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe')));

DELETE FROM provider_resource_cursor
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'))
   OR snapshot_revision IN (SELECT snapshot_revision FROM provider_resource_snapshot WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe')));

DELETE FROM provider_resource_snapshot
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('stripe'));

DELETE FROM provider_default_account_history WHERE provider IN ('stripe');

DELETE FROM provider_account_cleanup WHERE provider IN ('stripe');

-- The attempts of the provider.
DELETE FROM provider_authorization_state WHERE provider IN ('stripe');

DELETE FROM provider_provisioning_receipt
WHERE provisioning_attempt_id IN (
  SELECT provisioning_attempt_id FROM provider_provisioning_attempt
  WHERE attempt_id IN (SELECT attempt_id FROM provider_connection_attempt WHERE provider IN ('stripe'))
);

DELETE FROM provider_provisioning_attempt
WHERE attempt_id IN (SELECT attempt_id FROM provider_connection_attempt WHERE provider IN ('stripe'));

DELETE FROM provider_connection_attempt WHERE provider IN ('stripe');

-- The accounts, then their connections.
DELETE FROM integration_account WHERE provider IN ('stripe');

DELETE FROM credential_rotation
WHERE provider_connection_id IN (SELECT provider_connection_id FROM provider_connection WHERE provider IN ('stripe'));

DELETE FROM provider_credential_generation WHERE provider IN ('stripe');

DELETE FROM external_identity_link_challenge
WHERE workspace_connection_id IN (SELECT provider_connection_id FROM provider_connection WHERE provider IN ('stripe'));

DELETE FROM external_identity_link
WHERE workspace_connection_id IN (SELECT provider_connection_id FROM provider_connection WHERE provider IN ('stripe'));

DELETE FROM provider_connection WHERE provider IN ('stripe');
