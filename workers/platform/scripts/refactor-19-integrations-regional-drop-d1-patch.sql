-- Regional database patch: drops four tables and their indexes and triggers.
-- Refactor 19, step 10 removed the custom connectors and Discord. No code of
-- the new Worker reads these tables, so they go:
--   custom_connector_setup_attempt (indexes
--     idx_custom_connector_setup_open_new_account,
--     idx_custom_connector_setup_open_existing_account,
--     idx_custom_connector_setup_expiry; triggers
--     custom_connector_setup_identity_immutable,
--     custom_connector_setup_revision_advance,
--     custom_connector_setup_transition,
--     custom_connector_setup_candidate_immutable,
--     custom_connector_setup_terminal_immutable)
--   custom_connector_account_binding (indexes
--     idx_custom_connector_account_default,
--     idx_custom_connector_account_revision)
--   custom_connector_revision (index idx_custom_connector_revision_review;
--     triggers custom_connector_revision_content_immutable,
--     custom_connector_revision_transition,
--     custom_connector_revision_validation_immutable,
--     custom_connector_revision_approval_immutable,
--     custom_connector_revision_terminal_immutable,
--     custom_connector_revision_sequence)
--   discord_interaction_install (index idx_discord_interaction_application)
-- A table drop takes its indexes and triggers with it. custom_connector stays,
-- empty: provider_connection and integration_account name it in a foreign
-- key, and only a rebuild of those tables can remove it.
--
-- The Worker that runs before the release reads these tables. Apply this
-- patch to each deployed REGIONAL database only AFTER the Worker upload, and
-- after refactor-19-integrations-regional-d1-patch.sql:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/refactor-19-integrations-regional-drop-d1-patch.sql
-- A second run changes nothing.
DROP TABLE IF EXISTS custom_connector_setup_attempt;

DROP TABLE IF EXISTS custom_connector_account_binding;

DROP TABLE IF EXISTS custom_connector_revision;

DROP TABLE IF EXISTS discord_interaction_install;
