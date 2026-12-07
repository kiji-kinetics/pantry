-- Regional database patch, data only: no table, index or trigger changes.
-- Refactor 19, step 10: Airtable, Notion, Dropbox, Discord and the custom
-- connectors are gone. The new Worker parses no account, connection, grant,
-- surface or capability of them, so their stored rows go: the rows of the
-- custom connector tables first, then the rows below each account of a removed
-- provider, then the accounts, then their connections, then the connectors.
-- Audit rows (tool_call, cue_log) keep their row and lose the link. A policy
-- row or a grant of a removed capability goes too: an unknown capability id
-- makes the read of the capability policies fail. The CHECK lists of the
-- provider and kind columns keep the old values: a table rebuild would break
-- the Worker that runs during the release.
--
-- Apply to each deployed REGIONAL database just BEFORE the Worker upload:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/refactor-19-integrations-regional-d1-patch.sql
-- After the upload, apply refactor-19-integrations-regional-drop-d1-patch.sql.
-- A second run before the drop patch changes nothing.
-- The custom connector tables, children first.
DELETE FROM custom_connector_setup_attempt;

DELETE FROM custom_connector_account_binding;

DELETE FROM custom_connector_revision;

-- Discord installations and the surfaces of Discord and Dropbox.
DELETE FROM discord_interaction_install;

DELETE FROM thread_binding WHERE surface_kind IN ('discord', 'dropbox');

UPDATE cue_log SET surface_kind = NULL, surface_thread_id = NULL
WHERE surface_kind IN ('discord', 'dropbox');

DELETE FROM surface_installation WHERE surface_kind IN ('discord', 'dropbox');

DELETE FROM cue_subscription WHERE source IN ('airtable', 'notion', 'dropbox', 'discord');

DELETE FROM cue_log WHERE source IN ('airtable', 'notion', 'dropbox', 'discord');

-- Dropbox file segments in the context index.
DELETE FROM context_projection
WHERE source_kind = 'file_segment'
  AND json_extract(source_json, '$.provider') = 'dropbox';

-- The policy rows and the grants of the removed capabilities, and the grants
-- whose subject is a conversation of a removed account.
DELETE FROM organisation_capability_policy
WHERE capability_id IN ('airtable.api.read', 'airtable.api.write', 'custom_connector.draft', 'custom_connector.read', 'custom_connector.write');

DELETE FROM file_projection_outbox
WHERE (organisation_id, grant_id) IN (
  SELECT organisation_id, grant_id FROM access_grant
  WHERE json_extract(target_json, '$.capabilityId') IN ('airtable.api.read', 'airtable.api.write', 'custom_connector.draft', 'custom_connector.read', 'custom_connector.write')
     OR json_extract(target_json, '$.kind') = 'custom_connector_operation'
     OR json_extract(subject_json, '$.integrationAccountId') IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'))
);

DELETE FROM file_grant_admission
WHERE (organisation_id, grant_id) IN (
  SELECT organisation_id, grant_id FROM access_grant
  WHERE json_extract(target_json, '$.capabilityId') IN ('airtable.api.read', 'airtable.api.write', 'custom_connector.draft', 'custom_connector.read', 'custom_connector.write')
     OR json_extract(target_json, '$.kind') = 'custom_connector_operation'
     OR json_extract(subject_json, '$.integrationAccountId') IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'))
);

DELETE FROM file_grant_sync
WHERE (organisation_id, grant_id) IN (
  SELECT organisation_id, grant_id FROM access_grant
  WHERE json_extract(target_json, '$.capabilityId') IN ('airtable.api.read', 'airtable.api.write', 'custom_connector.draft', 'custom_connector.read', 'custom_connector.write')
     OR json_extract(target_json, '$.kind') = 'custom_connector_operation'
     OR json_extract(subject_json, '$.integrationAccountId') IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'))
);

DELETE FROM access_grant
WHERE json_extract(target_json, '$.capabilityId') IN ('airtable.api.read', 'airtable.api.write', 'custom_connector.draft', 'custom_connector.read', 'custom_connector.write')
   OR json_extract(target_json, '$.kind') = 'custom_connector_operation'
   OR json_extract(subject_json, '$.integrationAccountId') IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

-- Rows that name the provider.
DELETE FROM credential_ref WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api');

DELETE FROM onboarding_support_reference WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api');

DELETE FROM provider_account_tombstone WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api');

-- Rows below an account of the provider. Audit rows keep their row and
-- lose the link.
UPDATE tool_call SET integration_account_id = NULL
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

UPDATE cue_log SET integration_account_id = NULL
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM thread_binding
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM surface_installation
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM organisation_communication_destination
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM provider_webhook
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM provider_manifest_observation
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM thread_file_watch
WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api') OR integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM file_projection_outbox
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'))
   OR grant_id IN (SELECT grant_id FROM access_grant WHERE json_extract(target_json, '$.integrationAccountId') IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api')));

DELETE FROM file_grant_admission
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'))
   OR grant_id IN (SELECT grant_id FROM access_grant WHERE json_extract(target_json, '$.integrationAccountId') IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api')));

DELETE FROM file_grant_sync
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'))
   OR grant_id IN (SELECT grant_id FROM access_grant WHERE json_extract(target_json, '$.integrationAccountId') IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api')));

DELETE FROM file_resource_source
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM file_provider_cursor
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM file_extraction_budget
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM access_grant
WHERE json_extract(target_json, '$.integrationAccountId') IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM provider_discovered_resource
WHERE snapshot_revision IN (SELECT snapshot_revision FROM provider_resource_snapshot WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api')));

DELETE FROM provider_resource_cursor
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'))
   OR snapshot_revision IN (SELECT snapshot_revision FROM provider_resource_snapshot WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api')));

DELETE FROM provider_resource_snapshot
WHERE integration_account_id IN (SELECT integration_account_id FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM provider_default_account_history WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api');

DELETE FROM provider_account_cleanup WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api');

-- The attempts of the provider.
DELETE FROM provider_authorization_state WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api');

DELETE FROM provider_provisioning_receipt
WHERE provisioning_attempt_id IN (
  SELECT provisioning_attempt_id FROM provider_provisioning_attempt
  WHERE attempt_id IN (SELECT attempt_id FROM provider_connection_attempt WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'))
);

DELETE FROM provider_provisioning_attempt
WHERE attempt_id IN (SELECT attempt_id FROM provider_connection_attempt WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM provider_connection_attempt WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api');

-- The accounts, then their connections.
DELETE FROM integration_account WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api');

DELETE FROM credential_rotation
WHERE provider_connection_id IN (SELECT provider_connection_id FROM provider_connection WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM provider_credential_generation WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api');

DELETE FROM external_identity_link_challenge
WHERE workspace_connection_id IN (SELECT provider_connection_id FROM provider_connection WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM external_identity_link
WHERE workspace_connection_id IN (SELECT provider_connection_id FROM provider_connection WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api'));

DELETE FROM provider_connection WHERE provider IN ('airtable', 'notion', 'dropbox', 'discord', 'custom_api');

-- The connectors, once no account or connection names them.
DELETE FROM custom_connector;
