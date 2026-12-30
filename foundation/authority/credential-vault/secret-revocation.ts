import type {
  OrganisationDatabase,
  OrganisationDatabaseSession,
} from "@kiji-kinetics/kernel/database-handles";

type Database = OrganisationDatabase | OrganisationDatabaseSession;

export type Guard = Readonly<{ sql: string; bindings: readonly unknown[] }>;

export function prepareVaultSecretRevocation(
  db: Database,
  input: Readonly<{ organisationId: string; handle: string; now: number }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE vault_secret SET revoked_at = ?
       WHERE organisation_id = ? AND vault_handle = ? AND revoked_at IS NULL`,
    )
    .bind(input.now, input.organisationId, input.handle);
}

export function prepareGuardedVaultSecretRevocation(
  db: Database,
  input: Readonly<{
    now: number;
    organisationId: string;
    handle: string;
    guard: Guard;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE vault_secret SET revoked_at = ? WHERE organisation_id = ? AND vault_handle = ? AND revoked_at IS NULL AND ${input.guard.sql}`,
    )
    .bind(
      input.now,
      input.organisationId,
      input.handle,
      ...input.guard.bindings,
    );
}

export function prepareArchivedOrganisationSecretsRevocation(
  db: Database,
  input: Readonly<{
    now: number;
    organisationId: string;
    sharedHandles: string;
    guard: Guard;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE vault_secret SET revoked_at = ?
         WHERE organisation_id = ? AND revoked_at IS NULL
           AND vault_handle NOT IN (SELECT value FROM json_each(?)) AND ${input.guard.sql}`,
    )
    .bind(
      input.now,
      input.organisationId,
      input.sharedHandles,
      ...input.guard.bindings,
    );
}

export function prepareSupersededGenerationSecretsRevocation(
  db: Database,
  input: Readonly<{
    now: number;
    organisationId: string;
    providerConnectionId: string;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE vault_secret
       SET revoked_at = COALESCE(revoked_at, ?)
       WHERE organisation_id = ?
         AND vault_handle IN (
           SELECT credential_ref
           FROM provider_credential_generation
           WHERE organisation_id = ? AND provider_connection_id = ?
             AND lifecycle = 'superseded'
         )`,
    )
    .bind(
      input.now,
      input.organisationId,
      input.organisationId,
      input.providerConnectionId,
    );
}

export function prepareCredentialRefRevocation(
  db: Database,
  input: Readonly<{ now: number; organisationId: string; handle: string }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE credential_ref SET revoked_at = ?
         WHERE organisation_id = ? AND vault_handle = ? AND revoked_at IS NULL`,
    )
    .bind(input.now, input.organisationId, input.handle);
}

export function prepareGuardedCredentialRefRevocation(
  db: Database,
  input: Readonly<{
    now: number;
    organisationId: string;
    handle: string;
    guard: Guard;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE credential_ref SET revoked_at = ? WHERE organisation_id = ? AND vault_handle = ? AND revoked_at IS NULL AND ${input.guard.sql}`,
    )
    .bind(
      input.now,
      input.organisationId,
      input.handle,
      ...input.guard.bindings,
    );
}

export function prepareArchivedOrganisationCredentialRefsRevocation(
  db: Database,
  input: Readonly<{ now: number; organisationId: string; guard: Guard }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE credential_ref SET revoked_at = ?
         WHERE organisation_id = ? AND revoked_at IS NULL AND ${input.guard.sql}`,
    )
    .bind(input.now, input.organisationId, ...input.guard.bindings);
}

export function prepareReplacedSurfaceTokenRevocation(
  db: Database,
  input: Readonly<{
    installedAt: number;
    organisationId: string;
    integrationAccountId: string;
    botTokenRef: string;
    guard: Guard;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE vault_secret
       SET revoked_at = ?
       WHERE organisation_id = ?
         AND vault_handle = (
           SELECT bot_token_ref
           FROM surface_installation
           WHERE integration_account_id = ?
         )
         AND vault_handle <> ?
         AND revoked_at IS NULL AND ${input.guard.sql}`,
    )
    .bind(
      input.installedAt,
      input.organisationId,
      input.integrationAccountId,
      input.botTokenRef,
      ...input.guard.bindings,
    );
}
