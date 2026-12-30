import type {
  OrganisationDatabase,
  OrganisationDatabaseSession,
} from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationPurgeContext } from "@kiji-kinetics/tenancy/data/organisation-lifecycle-port";
import type { RowGuard } from "@kiji-kinetics/tenancy/data/shared-rows/organisation-row";

type Database = OrganisationDatabase | OrganisationDatabaseSession;

export function prepareCleanedConnectionGenerationsRevocation(
  db: Database,
  input: Readonly<{ now: number; providerConnectionId: string }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE provider_credential_generation
         SET lifecycle = 'revoked', revoked_at = ?
         WHERE provider_connection_id = ? AND lifecycle IN ('active', 'superseded')`,
    )
    .bind(input.now, input.providerConnectionId);
}

export function prepareSupersededGenerationsRevocation(
  db: Database,
  input: Readonly<{
    now: number;
    organisationId: string;
    providerConnectionId: string;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE provider_credential_generation
       SET lifecycle = 'revoked',
           revoked_at = COALESCE(revoked_at, ?),
           superseded_at = COALESCE(superseded_at, ?)
       WHERE organisation_id = ? AND provider_connection_id = ?
         AND lifecycle = 'superseded'`,
    )
    .bind(
      input.now,
      input.now,
      input.organisationId,
      input.providerConnectionId,
    );
}

export function prepareRemovedConnectionGenerationsRevocation(
  db: Database,
  input: Readonly<{
    now: number;
    organisationId: string;
    providerConnectionId: string;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE provider_credential_generation
           SET lifecycle = 'revoked', revoked_at = ?, superseded_at = NULL
           WHERE organisation_id = ? AND provider_connection_id = ?
             AND lifecycle IN ('active', 'superseded')`,
    )
    .bind(input.now, input.organisationId, input.providerConnectionId);
}

export function prepareArchivedOrganisationGenerationsRevocation(
  db: Database,
  input: Readonly<{ now: number; organisationId: string; guard: RowGuard }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE provider_credential_generation
         SET lifecycle = 'revoked', revoked_at = ?
         WHERE organisation_id = ? AND lifecycle IN ('active', 'superseded') AND ${input.guard.sql}`,
    )
    .bind(input.now, input.organisationId, ...input.guard.bindings);
}

export function prepareCredentialHandleGenerationsRevocation(
  db: Database,
  input: Readonly<{ now: number; organisationId: string; handle: string }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE provider_credential_generation
         SET lifecycle = 'revoked', revoked_at = COALESCE(revoked_at, ?)
         WHERE organisation_id = ? AND credential_ref = ?
           AND lifecycle IN ('active', 'superseded')`,
    )
    .bind(input.now, input.organisationId, input.handle);
}

export function prepareDisconnectedAccountGenerationsRevocation(
  db: Database,
  input: Readonly<{
    now: number;
    organisationId: string;
    integrationAccountId: string;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE provider_credential_generation SET lifecycle = 'revoked', revoked_at = ?
         WHERE organisation_id = ? AND provider_connection_id IN (
           SELECT provider_connection_id FROM integration_account
           WHERE organisation_id = ? AND integration_account_id = ?
         ) AND lifecycle != 'revoked'`,
    )
    .bind(
      input.now,
      input.organisationId,
      input.organisationId,
      input.integrationAccountId,
    );
}

export function prepareOrganisationPurgeCredentialGenerations(
  context: OrganisationPurgeContext,
): D1PreparedStatement[] {
  return [
    ...context.connections.map((connection) =>
      context.session
        .prepare(
          `UPDATE provider_credential_generation SET credential_ref = ?
           WHERE provider_connection_id = ? AND ${context.purged.sql}`,
        )
        .bind(
          `vault:archived:${connection.id}:revoked`,
          connection.id,
          ...context.purged.bindings,
        ),
    ),
  ];
}
