// The writes of the table `provider_connection` that other modules put into
// their own batch (Refactor 17: only the owner of a table writes it). Each
// statement keeps the text and the values of the site that it came from.
import type {
  OrganisationDatabase,
  OrganisationDatabaseSession,
} from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationPurgeContext } from "@kiji-kinetics/tenancy/data/organisation-lifecycle-port";
import type { RowGuard } from "@kiji-kinetics/tenancy/data/shared-rows/organisation-row";

type Database = OrganisationDatabase | OrganisationDatabaseSession;

/** Moves an active connection to the next generation of a rotated credential. */
export function prepareConnectionCredentialRotation(
  db: Database,
  input: Readonly<{
    replacementHandle: string;
    now: number;
    organisationId: string;
    providerConnectionId: string;
    credentialGeneration: number;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE provider_connection
         SET credential_generation = credential_generation + 1,
             credential_ref = ?, updated_at = ?
         WHERE organisation_id = ? AND provider_connection_id = ?
           AND credential_generation = ? AND lifecycle = 'active'`,
    )
    .bind(
      input.replacementHandle,
      input.now,
      input.organisationId,
      input.providerConnectionId,
      input.credentialGeneration,
    );
}

/** Revokes a connection that a provider cleanup ended. */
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

/** Revokes the connection of a removed account. */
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

/** Revokes every live connection of an archived Organisation, under the guard. */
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

/** Revokes the live connections that hold a revoked credential. */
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

/** Revokes the connection of a disconnected account. */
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

/**
 * The archive of an Organisation disables each connection that is not
 * disabled or revoked, while the guard holds.
 */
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

/** The purge pseudonymizes the connections. */
export function prepareOrganisationPurgeConnections(
  context: OrganisationPurgeContext,
): D1PreparedStatement[] {
  return [
    ...context.connections.map((connection) =>
      context.session
        .prepare(
          // A shared-application connection has no organisation credential to
          // pseudonymize, and its authority branch requires the handle to stay
          // null, so only the organisation-credential branch is rewritten.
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
