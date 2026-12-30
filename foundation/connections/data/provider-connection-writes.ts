import type {
  OrganisationDatabase,
  OrganisationDatabaseSession,
} from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationPurgeContext } from "@kiji-kinetics/tenancy/data/organisation-lifecycle-port";
import type { RowGuard } from "@kiji-kinetics/tenancy/data/shared-rows/organisation-row";

type Database = OrganisationDatabase | OrganisationDatabaseSession;

export function prepareCleanedConnectionRevocation(
  db: Database,
  input: Readonly<{ now: number; providerConnectionId: string }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE provider_connection
         SET lifecycle = 'revoked', revoked_at = ?, disabled_at = NULL, updated_at = ?
         WHERE provider_connection_id = ? AND lifecycle != 'revoked'`,
    )
    .bind(input.now, input.now, input.providerConnectionId);
}

export function prepareRemovedConnectionRevocation(
  db: Database,
  input: Readonly<{
    now: number;
    organisationId: string;
    providerConnectionId: string;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE provider_connection
           SET lifecycle = 'revoked', disabled_at = NULL,
               revoked_at = ?, updated_at = ?
           WHERE organisation_id = ? AND provider_connection_id = ?
             AND lifecycle != 'revoked'`,
    )
    .bind(
      input.now,
      input.now,
      input.organisationId,
      input.providerConnectionId,
    );
}

export function prepareArchivedOrganisationConnectionsRevocation(
  db: Database,
  input: Readonly<{ now: number; organisationId: string; guard: RowGuard }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE provider_connection
         SET lifecycle = 'revoked', revoked_at = ?, disabled_at = NULL, updated_at = ?
         WHERE organisation_id = ? AND lifecycle != 'revoked' AND ${input.guard.sql}`,
    )
    .bind(input.now, input.now, input.organisationId, ...input.guard.bindings);
}

export function prepareCredentialHandleConnectionsRevocation(
  db: Database,
  input: Readonly<{ now: number; organisationId: string; handle: string }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE provider_connection
         SET lifecycle = 'revoked', disabled_at = NULL,
             revoked_at = COALESCE(revoked_at, ?), updated_at = ?
         WHERE organisation_id = ? AND credential_ref = ? AND lifecycle != 'revoked'`,
    )
    .bind(input.now, input.now, input.organisationId, input.handle);
}

export function prepareDisconnectedAccountConnectionRevocation(
  db: Database,
  input: Readonly<{
    now: number;
    organisationId: string;
    integrationAccountId: string;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE provider_connection SET lifecycle = 'revoked', updated_at = ?,
         revoked_at = ?, disabled_at = NULL WHERE organisation_id = ? AND provider_connection_id IN (
           SELECT provider_connection_id FROM integration_account
           WHERE organisation_id = ? AND integration_account_id = ?
         ) AND lifecycle != 'revoked'`,
    )
    .bind(
      input.now,
      input.now,
      input.organisationId,
      input.organisationId,
      input.integrationAccountId,
    );
}

export function prepareArchivedOrganisationConnectionsDisable(
  db: Database,
  input: Readonly<{
    organisationId: string;
    now: number;
    guard: RowGuard;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE provider_connection
       SET lifecycle = 'disabled', disabled_at = ?, revoked_at = NULL, updated_at = ?
       WHERE organisation_id = ? AND lifecycle NOT IN ('disabled', 'revoked') AND ${input.guard.sql}`,
    )
    .bind(
      input.now,
      input.now,
      input.organisationId,
      ...input.guard.bindings,
    );
}

export function prepareOrganisationPurgeConnections(
  context: OrganisationPurgeContext,
): D1PreparedStatement[] {
  return [
    ...context.connections.map((connection) =>
      context.session
        .prepare(
          `UPDATE provider_connection
           SET provider_subject_id = ?,
               credential_ref = CASE
                 WHEN authority_kind = 'connection_credential' THEN ?
                 ELSE NULL
               END,
               lifecycle = 'revoked', revoked_at = ?, disabled_at = NULL,
               updated_at = ?
           WHERE provider_connection_id = ? AND ${context.purged.sql}`,
        )
        .bind(
          `archived:${connection.providerSubjectHash}`,
          `vault:archived:${connection.id}:revoked`,
          context.now,
          context.now,
          connection.id,
          ...context.purged.bindings,
        ),
    ),
  ];
}
