-- Regional database patch: Refactor 19, step 5. The CHECK lists of the
-- provider and kind columns name only the providers that remain in code
-- (ConnectionProvider: slack, gmail, whatsapp, google_drive and square), and
-- the Shopify choice of the commerce system goes. SQLite cannot change a CHECK
-- in place, so each table is rebuilt: a new table, a copy of every row, a drop
-- of the old table and a rename.
--   Table thread_file_watch: dropped, with its indexes
--   idx_thread_file_watch_id, idx_thread_file_watch_account and
--   idx_thread_file_watch_thread. No code reads or writes it.
--   Table organisation_commerce_system: the column
--   shopify_integration_account_id and its index
--   organisation_commerce_system_shopify_account go. system_kind is
--   'builtin_commerce' only, and commerce_binding_id is NOT NULL. Index
--   organisation_commerce_system_commerce_binding: made again, without its
--   WHERE clause.
--   Table commerce_capability_activation: authority_kind is
--   'builtin_commerce' only. Indexes commerce_capability_activation_scope and
--   commerce_capability_activation_active_lookup: made again, unchanged.
--   Triggers commerce_capability_activation_authority_insert,
--   commerce_capability_activation_account_update and
--   commerce_capability_activation_authority_lifecycle_update: made again
--   without the Shopify account. Triggers
--   commerce_capability_activation_actor_insert and
--   commerce_capability_activation_actor_lifecycle_update: made again,
--   unchanged.
--   Table access_grant: a file grant names a Google Drive file only. The
--   Dropbox scopes and the custom connector operation go. Indexes
--   idx_access_grant_organisation_lifecycle and
--   idx_access_grant_organisation_changed: made again, unchanged.
--   Tables file_grant_sync, file_grant_admission and file_projection_outbox
--   refer to access_grant, so they are rebuilt with it. file_grant_admission
--   names google_drive only. Indexes idx_file_grant_sync_due,
--   idx_file_grant_admission_resource and idx_file_projection_outbox_pending:
--   made again, unchanged.
--   Table file_resource_source: google_drive only.
--   Table onboarding_support_reference: the five providers. Index
--   idx_onboarding_support_organisation_time: made again, unchanged.
--   Table provider_connection_attempt: the five providers. Tables
--   provider_authorization_state and provider_provisioning_attempt (the five
--   providers) refer to it, and provider_provisioning_receipt refers to
--   provider_provisioning_attempt, so the four are rebuilt together. Indexes
--   idx_provider_attempt_organisation_time, idx_provider_attempt_open and
--   idx_provider_authorization_state_expiry: made again, unchanged.
-- A child table is rebuilt with its parent: the new child refers to the new
-- parent, and the old children go before the old parent. A drop of a parent
-- that still has child rows fails the commit, also with deferred foreign keys.
-- provider_connection, integration_account and the empty custom_connector
-- keep their CHECKs: 30 tables refer to integration_account.
--
-- The Platform before this release writes only the values that stay, and only
-- its Organisation purge reads thread_file_watch. Apply to each deployed
-- REGIONAL database AFTER the Platform upload:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/refactor-19-provider-checks-regional-d1-patch.sql
-- A remote file runs as one unit. A second run deletes nothing and makes the
-- same tables again.
PRAGMA defer_foreign_keys = true;

-- Rows that still name a removed provider or kind. The data patches of
-- Refactor 19 deleted them, so these statements normally delete nothing; they
-- keep the copies below from failing. Children go before their parents.

DELETE FROM provider_provisioning_receipt
WHERE provisioning_attempt_id IN (
  SELECT provisioning_attempt_id FROM provider_provisioning_attempt
  WHERE provider NOT IN ('slack', 'gmail', 'whatsapp', 'google_drive', 'square')
     OR attempt_id IN (SELECT attempt_id FROM provider_connection_attempt WHERE provider NOT IN ('slack', 'gmail', 'whatsapp', 'google_drive', 'square'))
);

DELETE FROM provider_provisioning_attempt
WHERE provider NOT IN ('slack', 'gmail', 'whatsapp', 'google_drive', 'square')
   OR attempt_id IN (SELECT attempt_id FROM provider_connection_attempt WHERE provider NOT IN ('slack', 'gmail', 'whatsapp', 'google_drive', 'square'));

DELETE FROM provider_authorization_state
WHERE provider NOT IN ('slack', 'gmail', 'whatsapp', 'google_drive', 'square')
   OR attempt_id IN (SELECT attempt_id FROM provider_connection_attempt WHERE provider NOT IN ('slack', 'gmail', 'whatsapp', 'google_drive', 'square'));

DELETE FROM provider_connection_attempt WHERE provider NOT IN ('slack', 'gmail', 'whatsapp', 'google_drive', 'square');

DELETE FROM onboarding_support_reference WHERE provider NOT IN ('slack', 'gmail', 'whatsapp', 'google_drive', 'square');

DELETE FROM file_resource_source WHERE provider <> 'google_drive';

DELETE FROM file_projection_outbox
WHERE (organisation_id, grant_id) IN (
  SELECT organisation_id, grant_id FROM access_grant
  WHERE json_extract(target_json, '$.kind') = 'custom_connector_operation'
     OR (json_extract(target_json, '$.kind') = 'file_resource'
       AND json_extract(target_json, '$.scope.kind') <> 'gdrive_file')
);

DELETE FROM file_grant_sync
WHERE (organisation_id, grant_id) IN (
  SELECT organisation_id, grant_id FROM access_grant
  WHERE json_extract(target_json, '$.kind') = 'custom_connector_operation'
     OR (json_extract(target_json, '$.kind') = 'file_resource'
       AND json_extract(target_json, '$.scope.kind') <> 'gdrive_file')
);

DELETE FROM file_grant_admission
WHERE provider <> 'google_drive'
   OR (organisation_id, grant_id) IN (
  SELECT organisation_id, grant_id FROM access_grant
  WHERE json_extract(target_json, '$.kind') = 'custom_connector_operation'
     OR (json_extract(target_json, '$.kind') = 'file_resource'
       AND json_extract(target_json, '$.scope.kind') <> 'gdrive_file')
);

DELETE FROM access_grant
WHERE json_extract(target_json, '$.kind') = 'custom_connector_operation'
     OR (json_extract(target_json, '$.kind') = 'file_resource'
       AND json_extract(target_json, '$.scope.kind') <> 'gdrive_file');

DELETE FROM commerce_capability_activation WHERE authority_kind <> 'builtin_commerce';

DELETE FROM organisation_commerce_system
WHERE system_kind <> 'builtin_commerce' OR commerce_binding_id IS NULL;

-- No code reads or writes thread_file_watch. Its indexes go with it.

DROP TABLE IF EXISTS thread_file_watch;

-- The commerce system and its capability activations. The triggers of
-- commerce_capability_activation read organisation_commerce_system, so the
-- activation table (with its triggers) goes before the system table.

CREATE TABLE organisation_commerce_system_next (
  organisation_id TEXT PRIMARY KEY REFERENCES organisation (organisation_id),
  system_kind TEXT NOT NULL CHECK (system_kind = 'builtin_commerce'),
  commerce_binding_id TEXT NOT NULL REFERENCES commerce_merchant_binding (binding_id),
  revision INTEGER NOT NULL CHECK (revision > 0),
  selected_at INTEGER NOT NULL,
  selected_by_user_id TEXT NOT NULL
) STRICT;

INSERT INTO organisation_commerce_system_next (
  organisation_id, system_kind, commerce_binding_id, revision, selected_at,
  selected_by_user_id
)
SELECT
  organisation_id, system_kind, commerce_binding_id, revision, selected_at,
  selected_by_user_id
FROM organisation_commerce_system;

CREATE TABLE commerce_capability_activation_next (
  activation_id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  capability TEXT NOT NULL CHECK (capability IN ('core', 'online_commerce')),
  scope_kind TEXT NOT NULL CHECK (scope_kind = 'organisation'),
  location_id TEXT CHECK (location_id IS NULL),
  authority_kind TEXT NOT NULL CHECK (authority_kind = 'builtin_commerce'),
  integration_account_id TEXT NOT NULL,
  commerce_system_revision INTEGER NOT NULL CHECK (commerce_system_revision > 0),
  contract_revision TEXT NOT NULL,
  lifecycle TEXT NOT NULL CHECK (
    lifecycle IN ('configured', 'active', 'inactive')
  ),
  revision INTEGER NOT NULL CHECK (revision > 0),
  configured_at INTEGER NOT NULL,
  configured_by_user_id TEXT NOT NULL,
  activated_at INTEGER,
  activated_by_user_id TEXT,
  inactivated_at INTEGER,
  inactivated_by_user_id TEXT,
  inactivation_reason TEXT,
  CHECK (
    (lifecycle = 'configured'
      AND activated_at IS NULL
      AND activated_by_user_id IS NULL
      AND inactivated_at IS NULL
      AND inactivated_by_user_id IS NULL
      AND inactivation_reason IS NULL)
    OR
    (lifecycle = 'active'
      AND activated_at IS NOT NULL
      AND activated_by_user_id IS NOT NULL
      AND inactivated_at IS NULL
      AND inactivated_by_user_id IS NULL
      AND inactivation_reason IS NULL)
    OR
    (lifecycle = 'inactive'
      AND activated_at IS NOT NULL
      AND activated_by_user_id IS NOT NULL
      AND inactivated_at IS NOT NULL
      AND inactivated_by_user_id IS NOT NULL
      AND inactivation_reason IS NOT NULL)
  )
) STRICT;

INSERT INTO commerce_capability_activation_next (
  activation_id, organisation_id, capability, scope_kind, location_id,
  authority_kind, integration_account_id, commerce_system_revision,
  contract_revision, lifecycle, revision, configured_at,
  configured_by_user_id, activated_at, activated_by_user_id, inactivated_at,
  inactivated_by_user_id, inactivation_reason
)
SELECT
  activation_id, organisation_id, capability, scope_kind, location_id,
  authority_kind, integration_account_id, commerce_system_revision,
  contract_revision, lifecycle, revision, configured_at,
  configured_by_user_id, activated_at, activated_by_user_id, inactivated_at,
  inactivated_by_user_id, inactivation_reason
FROM commerce_capability_activation;

DROP TABLE commerce_capability_activation;

DROP TABLE organisation_commerce_system;

ALTER TABLE organisation_commerce_system_next RENAME TO organisation_commerce_system;

ALTER TABLE commerce_capability_activation_next RENAME TO commerce_capability_activation;

CREATE UNIQUE INDEX organisation_commerce_system_commerce_binding
ON organisation_commerce_system (commerce_binding_id);

CREATE UNIQUE INDEX commerce_capability_activation_scope
ON commerce_capability_activation (
  organisation_id,
  capability,
  scope_kind,
  COALESCE(location_id, '')
);

CREATE INDEX commerce_capability_activation_active_lookup
ON commerce_capability_activation (
  organisation_id,
  capability,
  lifecycle,
  scope_kind,
  location_id
);

CREATE TRIGGER commerce_capability_activation_authority_insert
BEFORE INSERT ON commerce_capability_activation
WHEN NOT EXISTS (SELECT 1 FROM organisation_placement import_placement WHERE import_placement.organisation_id = NEW.organisation_id AND import_placement.status = 'reserved' AND NOT EXISTS (SELECT 1 FROM organisation_placement live_placement WHERE live_placement.organisation_id = NEW.organisation_id AND live_placement.status = 'active'))
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1
    FROM organisation_commerce_system AS selected
    JOIN commerce_merchant_binding AS binding
      ON binding.binding_id = selected.commerce_binding_id
     AND binding.organisation_id = selected.organisation_id
    WHERE selected.organisation_id = NEW.organisation_id
      AND selected.revision = NEW.commerce_system_revision
      AND binding.integration_account_id = NEW.integration_account_id
  ) THEN RAISE(ABORT, 'commerce_capability_activation_authority_mismatch') END);
END;

CREATE TRIGGER commerce_capability_activation_actor_insert
BEFORE INSERT ON commerce_capability_activation
WHEN NOT EXISTS (SELECT 1 FROM organisation_placement import_placement WHERE import_placement.organisation_id = NEW.organisation_id AND import_placement.status = 'reserved' AND NOT EXISTS (SELECT 1 FROM organisation_placement live_placement WHERE live_placement.organisation_id = NEW.organisation_id AND live_placement.status = 'active'))
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1
    FROM organisation
    JOIN organisation_onboarding AS onboarding
      ON onboarding.organisation_id = organisation.organisation_id
     AND onboarding.lifecycle = 'active'
    JOIN service_role_grant AS membership
      ON membership.organisation_id = organisation.organisation_id
     AND membership.user_id = NEW.configured_by_user_id
     AND membership.status = 'active'
    WHERE organisation.organisation_id = NEW.organisation_id
      AND organisation.status = 'active'
  ) THEN RAISE(ABORT, 'commerce_capability_activation_actor_mismatch') END);
END;

CREATE TRIGGER commerce_capability_activation_account_update
BEFORE UPDATE OF organisation_id, authority_kind, integration_account_id
ON commerce_capability_activation
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1
    FROM organisation_commerce_system AS selected
    JOIN commerce_merchant_binding AS binding
      ON binding.binding_id = selected.commerce_binding_id
     AND binding.organisation_id = selected.organisation_id
    WHERE selected.organisation_id = NEW.organisation_id
      AND selected.revision = NEW.commerce_system_revision
      AND binding.integration_account_id = NEW.integration_account_id
  ) THEN RAISE(ABORT, 'commerce_capability_activation_authority_mismatch') END);
END;

CREATE TRIGGER commerce_capability_activation_authority_lifecycle_update
BEFORE UPDATE OF lifecycle, revision, activated_by_user_id,
  inactivated_by_user_id
ON commerce_capability_activation
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1
    FROM organisation_commerce_system AS selected
    JOIN commerce_merchant_binding AS binding
      ON binding.binding_id = selected.commerce_binding_id
     AND binding.organisation_id = selected.organisation_id
    WHERE selected.organisation_id = NEW.organisation_id
      AND selected.revision = NEW.commerce_system_revision
      AND binding.integration_account_id = NEW.integration_account_id
  ) THEN RAISE(ABORT, 'commerce_capability_activation_authority_mismatch') END);
END;

CREATE TRIGGER commerce_capability_activation_actor_lifecycle_update
BEFORE UPDATE OF lifecycle, revision, activated_by_user_id,
  inactivated_by_user_id
ON commerce_capability_activation
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1
    FROM organisation
    JOIN organisation_onboarding AS onboarding
      ON onboarding.organisation_id = organisation.organisation_id
     AND onboarding.lifecycle = 'active'
    JOIN service_role_grant AS membership
      ON membership.organisation_id = organisation.organisation_id
     AND membership.user_id = CASE NEW.lifecycle
       WHEN 'active' THEN NEW.activated_by_user_id
       WHEN 'inactive' THEN NEW.inactivated_by_user_id
       ELSE NEW.configured_by_user_id
     END
     AND membership.status = 'active'
    WHERE organisation.organisation_id = NEW.organisation_id
      AND organisation.status = 'active'
  ) THEN RAISE(ABORT, 'commerce_capability_activation_actor_mismatch') END);
END;

-- The access grants and the three tables that refer to them. Each new child
-- table refers to access_grant_next, and the rename of access_grant_next makes
-- that reference name access_grant again. The old children go before the old
-- parent, so no row is left without its parent.

CREATE TABLE access_grant_next (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  grant_id TEXT NOT NULL,
  subject_json TEXT NOT NULL CHECK (json_valid(subject_json)),
  target_json TEXT NOT NULL CHECK (json_valid(target_json)),
  lifecycle TEXT NOT NULL CHECK (lifecycle IN ('active', 'revoked')),
  revision INTEGER NOT NULL CHECK (revision > 0),
  reason TEXT,
  provenance_json TEXT NOT NULL CHECK (json_valid(provenance_json)),
  changed_at INTEGER NOT NULL,
  PRIMARY KEY (organisation_id, grant_id),
  CHECK (COALESCE((
    json_type(target_json, '$.capabilityId') = 'text' AND
    length(trim(json_extract(target_json, '$.capabilityId'))) > 0 AND
    json_type(target_json, '$.capabilityVersion') = 'integer' AND
    json_extract(target_json, '$.capabilityVersion') > 0 AND
    (
      (
        json_extract(target_json, '$.kind') = 'platform_capability' AND
        json_type(target_json, '$.scope') IS NULL AND
        json_type(target_json, '$.target') IS NULL AND
        json_type(target_json, '$.integrationAccountId') IS NULL AND
        json_type(target_json, '$.resourceScope') IS NULL
      ) OR
      (
        json_extract(target_json, '$.kind') = 'provider_resource' AND
        json_type(target_json, '$.integrationAccountId') = 'text' AND
        length(trim(json_extract(target_json, '$.integrationAccountId'))) > 0 AND
        json_type(target_json, '$.resourceScope') = 'text' AND
        length(trim(json_extract(target_json, '$.resourceScope'))) > 0 AND
        json_type(target_json, '$.scope') IS NULL AND
        json_type(target_json, '$.target') IS NULL
      ) OR
      (
        json_extract(target_json, '$.kind') = 'file_resource' AND
        json_extract(target_json, '$.capabilityId') = 'file.read' AND
        json_type(target_json, '$.integrationAccountId') = 'text' AND
        length(trim(json_extract(target_json, '$.integrationAccountId'))) > 0 AND
        json_type(target_json, '$.scope') = 'object' AND
        json_extract(target_json, '$.scope.kind') = 'gdrive_file' AND
        json_type(target_json, '$.scope.providerFileId') = 'text' AND
        length(trim(json_extract(target_json, '$.scope.providerFileId'))) > 0 AND
        json_type(target_json, '$.scope.name') = 'text' AND
        length(trim(json_extract(target_json, '$.scope.name'))) > 0 AND
        json_type(target_json, '$.scope.providerFolderId') IS NULL AND
        json_type(target_json, '$.scope.pathDisplay') IS NULL AND
        json_type(target_json, '$.resourceScope') IS NULL AND
        json_type(target_json, '$.target') IS NULL
      ) OR
      (
        json_extract(target_json, '$.kind') = 'commerce_read' AND
        json_type(target_json, '$.scope') = 'object' AND
        json_extract(target_json, '$.scope.kind') IN ('entity_type', 'commerce_list', 'saved_selector') AND
        json_type(target_json, '$.target') IS NULL AND
        (
          (json_extract(target_json, '$.scope.kind') = 'entity_type' AND json_type(target_json, '$.scope.entityTypeId') = 'object') OR
          (json_extract(target_json, '$.scope.kind') = 'commerce_list' AND json_type(target_json, '$.scope.listId') = 'text') OR
          (json_extract(target_json, '$.scope.kind') = 'saved_selector' AND json_type(target_json, '$.scope.selector') = 'object')
        )
      ) OR
      (
        json_extract(target_json, '$.kind') = 'commerce_command' AND
        json_type(target_json, '$.scope') = 'object' AND
        json_extract(target_json, '$.scope.kind') IN (
          'entity_type', 'entity', 'relationship_definition', 'relationship',
          'commerce_list', 'commerce_list_entry', 'saved_selector', 'saved_view'
        ) AND
        json_type(target_json, '$.target') = 'object' AND
        json_extract(target_json, '$.target.kind') IN (
          'custom_entity', 'custom_relationship', 'commerce_list', 'commerce_list_entry',
          'saved_commerce_view', 'custom_entity_type', 'custom_relationship_definition',
          'system_entity_extension_schema'
        )
      )
    )
  ), 0) = 1),
  CHECK (
    (lifecycle = 'active' AND reason IS NULL) OR
    (lifecycle = 'revoked' AND reason IS NOT NULL)
  )
);

INSERT INTO access_grant_next (
  organisation_id, grant_id, subject_json, target_json, lifecycle, revision,
  reason, provenance_json, changed_at
)
SELECT
  organisation_id, grant_id, subject_json, target_json, lifecycle, revision,
  reason, provenance_json, changed_at
FROM access_grant;

CREATE TABLE file_grant_sync_next (
  organisation_id TEXT NOT NULL,
  grant_id TEXT NOT NULL,
  grant_revision INTEGER NOT NULL CHECK (grant_revision > 0),
  integration_account_id TEXT NOT NULL REFERENCES integration_account (integration_account_id),
  state TEXT NOT NULL CHECK (
    state IN ('pending', 'reconciling', 'ready', 'retry_wait', 'capped')
  ),
  lease_id TEXT,
  lease_expires_at INTEGER,
  started_at INTEGER,
  reconciled_at INTEGER,
  attempt INTEGER,
  reason TEXT,
  next_run_at INTEGER,
  observed_file_count INTEGER,
  max_file_count INTEGER,
  capped_at INTEGER,
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0),
  PRIMARY KEY (organisation_id, grant_id),
  FOREIGN KEY (organisation_id, grant_id) REFERENCES access_grant_next (organisation_id, grant_id),
  CHECK (
    (state = 'pending' AND next_run_at IS NOT NULL AND lease_id IS NULL AND
      lease_expires_at IS NULL AND started_at IS NULL AND reconciled_at IS NULL AND
      attempt IS NULL AND reason IS NULL AND observed_file_count IS NULL AND
      max_file_count IS NULL AND capped_at IS NULL) OR
    (state = 'reconciling' AND lease_id IS NOT NULL AND lease_expires_at IS NOT NULL AND
      started_at IS NOT NULL AND reconciled_at IS NULL AND attempt IS NULL AND
      reason IS NULL AND next_run_at IS NULL AND observed_file_count IS NULL AND
      max_file_count IS NULL AND capped_at IS NULL) OR
    (state = 'ready' AND reconciled_at IS NOT NULL AND next_run_at IS NOT NULL AND
      lease_id IS NULL AND lease_expires_at IS NULL AND started_at IS NULL AND
      attempt IS NULL AND reason IS NULL AND observed_file_count IS NULL AND
      max_file_count IS NULL AND capped_at IS NULL) OR
    (state = 'retry_wait' AND attempt > 0 AND reason IS NOT NULL AND next_run_at IS NOT NULL AND
      lease_id IS NULL AND lease_expires_at IS NULL AND started_at IS NULL AND
      reconciled_at IS NULL AND observed_file_count IS NULL AND max_file_count IS NULL AND
      capped_at IS NULL) OR
    (state = 'capped' AND observed_file_count > max_file_count AND max_file_count > 0 AND
      capped_at IS NOT NULL AND lease_id IS NULL AND lease_expires_at IS NULL AND
      started_at IS NULL AND reconciled_at IS NULL AND attempt IS NULL AND
      reason IS NULL AND next_run_at IS NULL)
  )
);

INSERT INTO file_grant_sync_next (
  organisation_id, grant_id, grant_revision, integration_account_id, state,
  lease_id, lease_expires_at, started_at, reconciled_at, attempt, reason,
  next_run_at, observed_file_count, max_file_count, capped_at, updated_at
)
SELECT
  organisation_id, grant_id, grant_revision, integration_account_id, state,
  lease_id, lease_expires_at, started_at, reconciled_at, attempt, reason,
  next_run_at, observed_file_count, max_file_count, capped_at, updated_at
FROM file_grant_sync;

CREATE TABLE file_grant_admission_next (
  organisation_id TEXT NOT NULL,
  grant_id TEXT NOT NULL,
  grant_revision INTEGER NOT NULL CHECK (grant_revision > 0),
  integration_account_id TEXT NOT NULL REFERENCES integration_account (integration_account_id),
  provider TEXT NOT NULL CHECK (provider = 'google_drive'),
  provider_file_id TEXT NOT NULL CHECK (length(trim(provider_file_id)) > 0),
  containing_scope_key TEXT NOT NULL CHECK (length(trim(containing_scope_key)) > 0),
  provider_revision_json TEXT NOT NULL CHECK (json_valid(provider_revision_json)),
  admitted_at INTEGER NOT NULL CHECK (admitted_at >= 0),
  PRIMARY KEY (
    organisation_id, grant_id, grant_revision, integration_account_id, provider_file_id
  ),
  FOREIGN KEY (organisation_id, grant_id) REFERENCES access_grant_next (organisation_id, grant_id)
);

INSERT INTO file_grant_admission_next (
  organisation_id, grant_id, grant_revision, integration_account_id,
  provider, provider_file_id, containing_scope_key, provider_revision_json,
  admitted_at
)
SELECT
  organisation_id, grant_id, grant_revision, integration_account_id,
  provider, provider_file_id, containing_scope_key, provider_revision_json,
  admitted_at
FROM file_grant_admission;

CREATE TABLE file_projection_outbox_next (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  outbox_id TEXT NOT NULL,
  integration_account_id TEXT NOT NULL REFERENCES integration_account (integration_account_id),
  grant_id TEXT NOT NULL,
  grant_revision INTEGER NOT NULL CHECK (grant_revision > 0),
  provider_file_id TEXT NOT NULL CHECK (length(trim(provider_file_id)) > 0),
  source_sequence INTEGER NOT NULL CHECK (source_sequence > 0),
  command_json TEXT NOT NULL CHECK (json_valid(command_json)),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  delivered_at INTEGER CHECK (delivered_at IS NULL OR delivered_at >= created_at),
  PRIMARY KEY (organisation_id, outbox_id),
  FOREIGN KEY (organisation_id, grant_id) REFERENCES access_grant_next (organisation_id, grant_id)
);

INSERT INTO file_projection_outbox_next (
  organisation_id, outbox_id, integration_account_id, grant_id,
  grant_revision, provider_file_id, source_sequence, command_json,
  created_at, delivered_at
)
SELECT
  organisation_id, outbox_id, integration_account_id, grant_id,
  grant_revision, provider_file_id, source_sequence, command_json,
  created_at, delivered_at
FROM file_projection_outbox;

DROP TABLE file_projection_outbox;

DROP TABLE file_grant_admission;

DROP TABLE file_grant_sync;

DROP TABLE access_grant;

ALTER TABLE access_grant_next RENAME TO access_grant;

ALTER TABLE file_grant_sync_next RENAME TO file_grant_sync;

ALTER TABLE file_grant_admission_next RENAME TO file_grant_admission;

ALTER TABLE file_projection_outbox_next RENAME TO file_projection_outbox;

CREATE INDEX idx_access_grant_organisation_lifecycle
  ON access_grant (organisation_id, lifecycle, revision);

CREATE INDEX idx_access_grant_organisation_changed
  ON access_grant (organisation_id, changed_at, grant_id);

CREATE INDEX idx_file_grant_sync_due
  ON file_grant_sync (organisation_id, state, next_run_at);

CREATE INDEX idx_file_grant_admission_resource
  ON file_grant_admission (
    organisation_id, integration_account_id, provider_file_id, grant_id, grant_revision
  );

CREATE INDEX idx_file_projection_outbox_pending
  ON file_projection_outbox (organisation_id, delivered_at, created_at, outbox_id);

-- The provider connection attempts and the three tables below them.

CREATE TABLE provider_connection_attempt_next (
  attempt_id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  provider TEXT NOT NULL CHECK (provider IN ('slack', 'gmail', 'whatsapp', 'google_drive', 'square')),
  environment TEXT NOT NULL CHECK (environment IN ('development', 'production')),
  user_id TEXT NOT NULL,
  existing_integration_account_id TEXT REFERENCES integration_account (integration_account_id),
  purpose TEXT NOT NULL CHECK (purpose IN ('connect', 'reconnect', 'rotate')),
  lifecycle TEXT NOT NULL CHECK (
    lifecycle IN (
      'created', 'authorizing', 'callback_received', 'provisioning',
      'connected', 'cancelled', 'failed', 'expired'
    )
  ),
  provider_state_id TEXT,
  authorization_started_at INTEGER,
  callback_receipt_id TEXT,
  callback_received_at INTEGER,
  provisioning_attempt_id TEXT,
  provisioning_phase TEXT,
  provisioning_started_at INTEGER,
  connection_id TEXT,
  integration_account_ids TEXT CHECK (
    integration_account_ids IS NULL OR json_valid(integration_account_ids)
  ),
  cancelled_by_user_id TEXT,
  cancelled_at INTEGER,
  failure_reason_code TEXT,
  failure_retryable INTEGER CHECK (
    failure_retryable IS NULL OR failure_retryable IN (0, 1)
  ),
  failure_correlation_id TEXT,
  failed_at INTEGER,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER,
  CHECK (expires_at > created_at),
  CHECK (
    (lifecycle = 'created' AND provider_state_id IS NULL AND
      authorization_started_at IS NULL AND callback_receipt_id IS NULL AND
      callback_received_at IS NULL AND provisioning_attempt_id IS NULL AND
      provisioning_phase IS NULL AND provisioning_started_at IS NULL AND
      connection_id IS NULL AND integration_account_ids IS NULL AND
      cancelled_by_user_id IS NULL AND cancelled_at IS NULL AND
      failure_reason_code IS NULL AND failure_retryable IS NULL AND
      failure_correlation_id IS NULL AND failed_at IS NULL AND completed_at IS NULL) OR
    (lifecycle = 'authorizing' AND provider_state_id IS NOT NULL AND
      authorization_started_at IS NOT NULL AND callback_receipt_id IS NULL AND
      callback_received_at IS NULL AND provisioning_attempt_id IS NULL AND
      provisioning_phase IS NULL AND provisioning_started_at IS NULL AND
      connection_id IS NULL AND integration_account_ids IS NULL AND
      cancelled_by_user_id IS NULL AND cancelled_at IS NULL AND
      failure_reason_code IS NULL AND failure_retryable IS NULL AND
      failure_correlation_id IS NULL AND failed_at IS NULL AND completed_at IS NULL) OR
    (lifecycle = 'callback_received' AND provider_state_id IS NOT NULL AND
      authorization_started_at IS NOT NULL AND callback_receipt_id IS NOT NULL AND
      callback_received_at IS NOT NULL AND provisioning_attempt_id IS NULL AND
      provisioning_phase IS NULL AND provisioning_started_at IS NULL AND
      connection_id IS NULL AND integration_account_ids IS NULL AND
      cancelled_by_user_id IS NULL AND cancelled_at IS NULL AND
      failure_reason_code IS NULL AND failure_retryable IS NULL AND
      failure_correlation_id IS NULL AND failed_at IS NULL AND completed_at IS NULL) OR
    (lifecycle = 'provisioning' AND provider_state_id IS NOT NULL AND
      authorization_started_at IS NOT NULL AND callback_receipt_id IS NOT NULL AND
      callback_received_at IS NOT NULL AND provisioning_attempt_id IS NOT NULL AND
      provisioning_phase IS NOT NULL AND provisioning_started_at IS NOT NULL AND
      connection_id IS NULL AND integration_account_ids IS NULL AND
      cancelled_by_user_id IS NULL AND cancelled_at IS NULL AND
      failure_reason_code IS NULL AND failure_retryable IS NULL AND
      failure_correlation_id IS NULL AND failed_at IS NULL AND completed_at IS NULL) OR
    (lifecycle = 'connected' AND provider_state_id IS NOT NULL AND
      authorization_started_at IS NOT NULL AND callback_receipt_id IS NOT NULL AND
      callback_received_at IS NOT NULL AND provisioning_attempt_id IS NOT NULL AND
      provisioning_phase IS NOT NULL AND provisioning_started_at IS NOT NULL AND
      connection_id IS NOT NULL AND integration_account_ids IS NOT NULL AND
      cancelled_by_user_id IS NULL AND cancelled_at IS NULL AND
      failure_reason_code IS NULL AND failure_retryable IS NULL AND
      failure_correlation_id IS NULL AND failed_at IS NULL AND completed_at IS NOT NULL) OR
    (lifecycle = 'cancelled' AND connection_id IS NULL AND
      integration_account_ids IS NULL AND cancelled_by_user_id IS NOT NULL AND
      cancelled_at IS NOT NULL AND failure_reason_code IS NULL AND
      failure_retryable IS NULL AND failure_correlation_id IS NULL AND
      failed_at IS NULL AND completed_at IS NOT NULL) OR
    (lifecycle = 'failed' AND connection_id IS NULL AND
      integration_account_ids IS NULL AND cancelled_by_user_id IS NULL AND
      cancelled_at IS NULL AND failure_reason_code IS NOT NULL AND
      failure_retryable IS NOT NULL AND failure_correlation_id IS NOT NULL AND
      failed_at IS NOT NULL AND completed_at IS NOT NULL) OR
    (lifecycle = 'expired' AND connection_id IS NULL AND
      integration_account_ids IS NULL AND cancelled_by_user_id IS NULL AND
      cancelled_at IS NULL AND failure_reason_code IS NULL AND
      failure_retryable IS NULL AND failure_correlation_id IS NULL AND
      failed_at IS NULL AND completed_at IS NOT NULL)
  )
);

INSERT INTO provider_connection_attempt_next (
  attempt_id, organisation_id, provider, environment, user_id,
  existing_integration_account_id, purpose, lifecycle, provider_state_id,
  authorization_started_at, callback_receipt_id, callback_received_at,
  provisioning_attempt_id, provisioning_phase, provisioning_started_at,
  connection_id, integration_account_ids, cancelled_by_user_id, cancelled_at,
  failure_reason_code, failure_retryable, failure_correlation_id, failed_at,
  expires_at, created_at, updated_at, completed_at
)
SELECT
  attempt_id, organisation_id, provider, environment, user_id,
  existing_integration_account_id, purpose, lifecycle, provider_state_id,
  authorization_started_at, callback_receipt_id, callback_received_at,
  provisioning_attempt_id, provisioning_phase, provisioning_started_at,
  connection_id, integration_account_ids, cancelled_by_user_id, cancelled_at,
  failure_reason_code, failure_retryable, failure_correlation_id, failed_at,
  expires_at, created_at, updated_at, completed_at
FROM provider_connection_attempt;

CREATE TABLE provider_authorization_state_next (
  provider_state_id TEXT PRIMARY KEY,
  state_hash TEXT NOT NULL UNIQUE,
  attempt_id TEXT NOT NULL UNIQUE REFERENCES provider_connection_attempt_next (attempt_id),
  organisation_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('slack', 'gmail', 'whatsapp', 'google_drive', 'square')),
  environment TEXT NOT NULL CHECK (environment IN ('development', 'production')),
  user_id TEXT NOT NULL,
  portal_subject_hash TEXT NOT NULL,
  nonce_hash TEXT NOT NULL,
  pkce_verifier TEXT,
  provider_context TEXT NOT NULL CHECK (json_valid(provider_context)),
  return_path TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  callback_code_hash TEXT,
  callback_receipt_id TEXT,
  invalidated_at INTEGER,
  invalidation_reason TEXT,
  CHECK (expires_at > created_at),
  CHECK (
    (consumed_at IS NULL AND callback_code_hash IS NULL AND callback_receipt_id IS NULL) OR
    (consumed_at IS NOT NULL AND callback_code_hash IS NOT NULL AND callback_receipt_id IS NOT NULL)
  ),
  CHECK (
    (invalidated_at IS NULL AND invalidation_reason IS NULL) OR
    (invalidated_at IS NOT NULL AND invalidation_reason IS NOT NULL)
  ),
  FOREIGN KEY (organisation_id) REFERENCES organisation (organisation_id)
);

INSERT INTO provider_authorization_state_next (
  provider_state_id, state_hash, attempt_id, organisation_id, provider,
  environment, user_id, portal_subject_hash, nonce_hash, pkce_verifier,
  provider_context, return_path, created_at, expires_at, consumed_at,
  callback_code_hash, callback_receipt_id, invalidated_at,
  invalidation_reason
)
SELECT
  provider_state_id, state_hash, attempt_id, organisation_id, provider,
  environment, user_id, portal_subject_hash, nonce_hash, pkce_verifier,
  provider_context, return_path, created_at, expires_at, consumed_at,
  callback_code_hash, callback_receipt_id, invalidated_at,
  invalidation_reason
FROM provider_authorization_state;

CREATE TABLE provider_provisioning_attempt_next (
  provisioning_attempt_id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL UNIQUE REFERENCES provider_connection_attempt_next (attempt_id),
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  provider TEXT NOT NULL CHECK (provider IN ('slack', 'gmail', 'whatsapp', 'google_drive', 'square')),
  environment TEXT NOT NULL CHECK (environment IN ('development', 'production')),
  lifecycle TEXT NOT NULL CHECK (
    lifecycle IN ('running', 'succeeded', 'failed_retryable', 'failed_terminal')
  ),
  phase TEXT NOT NULL CHECK (
    phase IN (
      'discovering_identity', 'persisting_credential', 'discovering_accounts',
      'reconciling_webhooks', 'discovering_resources',
      'verifying_connection', 'finalizing'
    )
  ),
  reason_code TEXT,
  correlation_id TEXT,
  started_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER,
  CHECK (
    (lifecycle = 'running' AND reason_code IS NULL AND correlation_id IS NULL AND completed_at IS NULL) OR
    (lifecycle = 'succeeded' AND reason_code IS NULL AND correlation_id IS NULL AND completed_at IS NOT NULL) OR
    (lifecycle IN ('failed_retryable', 'failed_terminal') AND
      reason_code IS NOT NULL AND correlation_id IS NOT NULL AND completed_at IS NOT NULL)
  )
);

INSERT INTO provider_provisioning_attempt_next (
  provisioning_attempt_id, attempt_id, organisation_id, provider,
  environment, lifecycle, phase, reason_code, correlation_id, started_at,
  updated_at, completed_at
)
SELECT
  provisioning_attempt_id, attempt_id, organisation_id, provider,
  environment, lifecycle, phase, reason_code, correlation_id, started_at,
  updated_at, completed_at
FROM provider_provisioning_attempt;

CREATE TABLE provider_provisioning_receipt_next (
  receipt_id TEXT PRIMARY KEY,
  provisioning_attempt_id TEXT NOT NULL REFERENCES provider_provisioning_attempt_next (provisioning_attempt_id),
  phase TEXT NOT NULL CHECK (
    phase IN (
      'discovering_identity', 'persisting_credential', 'discovering_accounts',
      'reconciling_webhooks', 'discovering_resources',
      'verifying_connection', 'finalizing'
    )
  ),
  receipt TEXT NOT NULL CHECK (json_valid(receipt)),
  completed_at INTEGER NOT NULL,
  UNIQUE (provisioning_attempt_id, phase)
);

INSERT INTO provider_provisioning_receipt_next (
  receipt_id, provisioning_attempt_id, phase, receipt, completed_at
)
SELECT
  receipt_id, provisioning_attempt_id, phase, receipt, completed_at
FROM provider_provisioning_receipt;

DROP TABLE provider_provisioning_receipt;

DROP TABLE provider_provisioning_attempt;

DROP TABLE provider_authorization_state;

DROP TABLE provider_connection_attempt;

ALTER TABLE provider_connection_attempt_next RENAME TO provider_connection_attempt;

ALTER TABLE provider_authorization_state_next RENAME TO provider_authorization_state;

ALTER TABLE provider_provisioning_attempt_next RENAME TO provider_provisioning_attempt;

ALTER TABLE provider_provisioning_receipt_next RENAME TO provider_provisioning_receipt;

CREATE INDEX idx_provider_attempt_organisation_time
  ON provider_connection_attempt (organisation_id, created_at DESC);

CREATE UNIQUE INDEX idx_provider_attempt_open
  ON provider_connection_attempt (
    organisation_id,
    provider,
    COALESCE(existing_integration_account_id, '')
  )
  WHERE lifecycle IN ('created', 'authorizing', 'callback_received', 'provisioning');

CREATE INDEX idx_provider_authorization_state_expiry
  ON provider_authorization_state (expires_at, consumed_at);

-- Two tables that no table refers to.

CREATE TABLE file_resource_source_next (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  integration_account_id TEXT NOT NULL REFERENCES integration_account (integration_account_id),
  provider TEXT NOT NULL CHECK (provider = 'google_drive'),
  provider_file_id TEXT NOT NULL CHECK (length(trim(provider_file_id)) > 0),
  source_sequence INTEGER NOT NULL CHECK (source_sequence > 0),
  provider_revision_json TEXT NOT NULL CHECK (json_valid(provider_revision_json)),
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
  display_path TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK (length(trim(media_type)) > 0),
  deep_link TEXT NOT NULL CHECK (length(trim(deep_link)) > 0),
  content_state TEXT NOT NULL CHECK (content_state IN ('pending', 'content', 'metadata_only')),
  content_digest TEXT,
  metadata_only_reason TEXT,
  segment_count INTEGER CHECK (segment_count IS NULL OR segment_count >= 0),
  observed_at INTEGER NOT NULL CHECK (observed_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= observed_at),
  PRIMARY KEY (organisation_id, integration_account_id, provider_file_id),
  CHECK (
    (content_state = 'pending' AND content_digest IS NULL AND metadata_only_reason IS NULL AND
      segment_count IS NULL) OR
    (content_state = 'content' AND content_digest IS NOT NULL AND metadata_only_reason IS NULL AND
      segment_count > 0) OR
    (content_state = 'metadata_only' AND content_digest IS NULL AND
      metadata_only_reason IS NOT NULL AND segment_count = 1)
  )
);

INSERT INTO file_resource_source_next (
  organisation_id, integration_account_id, provider, provider_file_id,
  source_sequence, provider_revision_json, display_name, display_path,
  media_type, deep_link, content_state, content_digest, metadata_only_reason,
  segment_count, observed_at, updated_at
)
SELECT
  organisation_id, integration_account_id, provider, provider_file_id,
  source_sequence, provider_revision_json, display_name, display_path,
  media_type, deep_link, content_state, content_digest, metadata_only_reason,
  segment_count, observed_at, updated_at
FROM file_resource_source;

CREATE TABLE onboarding_support_reference_next (
  support_reference TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('development', 'production')),
  actor_user_id TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  route TEXT NOT NULL,
  operation TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  retry_classification TEXT NOT NULL CHECK (
    retry_classification IN ('retryable', 'terminal')
  ),
  first_occurred_at INTEGER NOT NULL,
  latest_occurred_at INTEGER NOT NULL,
  occurrence_count INTEGER NOT NULL CHECK (occurrence_count > 0),
  resolved_at INTEGER, provider TEXT CHECK (
    provider IS NULL OR provider IN ('slack', 'gmail', 'whatsapp', 'google_drive', 'square')
  ), adapter_operation TEXT, lifecycle_before TEXT, lifecycle_after TEXT, redacted_provider_status TEXT, redacted_provider_request_id TEXT, durable_receipts TEXT CHECK (
    durable_receipts IS NULL OR json_valid(durable_receipts)
  ), last_successful_phase TEXT,
  CHECK (latest_occurred_at >= first_occurred_at),
  CHECK (resolved_at IS NULL OR resolved_at >= first_occurred_at)
);

INSERT INTO onboarding_support_reference_next (
  support_reference, organisation_id, environment, actor_user_id,
  correlation_id, route, operation, reason_code, retry_classification,
  first_occurred_at, latest_occurred_at, occurrence_count, resolved_at,
  provider, adapter_operation, lifecycle_before, lifecycle_after,
  redacted_provider_status, redacted_provider_request_id, durable_receipts,
  last_successful_phase
)
SELECT
  support_reference, organisation_id, environment, actor_user_id,
  correlation_id, route, operation, reason_code, retry_classification,
  first_occurred_at, latest_occurred_at, occurrence_count, resolved_at,
  provider, adapter_operation, lifecycle_before, lifecycle_after,
  redacted_provider_status, redacted_provider_request_id, durable_receipts,
  last_successful_phase
FROM onboarding_support_reference;

DROP TABLE onboarding_support_reference;

DROP TABLE file_resource_source;

ALTER TABLE file_resource_source_next RENAME TO file_resource_source;

ALTER TABLE onboarding_support_reference_next RENAME TO onboarding_support_reference;

CREATE INDEX idx_onboarding_support_organisation_time
  ON onboarding_support_reference (organisation_id, latest_occurred_at DESC);
