import type { UserId } from "@kiji-kinetics/control-api";
import type { OrganisationId, PersonId } from "@kiji-kinetics/kernel/ids";
import { isRecord } from "@kiji-kinetics/std";
import type { OrganisationQuerySource } from "@kiji-kinetics/tenancy/data/query-source";
import type { RowGuard } from "@kiji-kinetics/tenancy/data/shared-rows/organisation-row";
import type {
  FencedRead,
  OrganisationExecutionScope,
} from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { isOutsideAppId, type OutsideAppId } from "./apps";

/**
 * The connections of the outside AI apps (MCP-01): the allow of the
 * Organisation, and one row for each person and app. A connection lives while
 * its row is here, so an end works from the next call. A new sign-in of the
 * same app keeps the row, and a sign-in after an end gets a new id.
 */

/** A connection ends when it has no call and no sign-in in this time. */
export const IDLE_CONNECTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1_000;
/** A call writes the use of a read again only after this time. */
const USE_RECORD_MS = 60_000;

declare const connectionIdBrand: unique symbol;
export type ConnectionId = string & {
  readonly [connectionIdBrand]: "ConnectionId";
};

export function isConnectionId(value: unknown): value is ConnectionId {
  return typeof value === "string" && /^oac_[0-9a-f]{32}$/u.test(value);
}

function newConnectionId(): ConnectionId {
  return `oac_${crypto.randomUUID().replaceAll("-", "")}` as ConnectionId;
}

/** The time of the last use of each read, by the name of its tool. */
type ReadsUsed = Readonly<Record<string, number>>;

export type OutsideAppConnection = Readonly<{
  connectionId: ConnectionId;
  personId: string;
  app: OutsideAppId;
  connectedAt: number;
  readsUsed: ReadsUsed;
}>;

function idleBefore(now: number): number {
  return now - IDLE_CONNECTION_DAYS * DAY_MS;
}

function readsUsedOf(raw: unknown): ReadsUsed {
  const parsed: unknown = JSON.parse(String(raw));
  if (!isRecord(parsed)) throw new Error("reads_used is not a record");
  return Object.fromEntries(
    Object.entries(parsed).map(([tool, at]) => [tool, Number(at)]),
  );
}

/** The name of the shop, and if it allows outside apps now. */
export async function readShopPermission(
  db: OrganisationQuerySource,
  organisationId: OrganisationId,
): Promise<Readonly<{ name: string; outsideAppsAllowed: boolean }>> {
  const row = await db
    .prepare(
      `SELECT organisation.name, permission.allowed_at AS allowedAt
         FROM organisation LEFT JOIN outside_app_permission AS permission
           ON permission.organisation_id = organisation.organisation_id
        WHERE organisation.organisation_id = ?`,
    )
    .bind(organisationId)
    .first<{ name: string; allowedAt: number | null }>();
  return {
    name: row?.name ?? "",
    outsideAppsAllowed: row !== null && row.allowedAt !== null,
  };
}

/** `changed` is false when the Organisation had this value already. */
export async function setOutsideAppsAllowed(
  scope: OrganisationExecutionScope,
  change: Readonly<{ allowed: boolean; userId: UserId; now: number }>,
): Promise<Readonly<{ changed: boolean; ended: number }>> {
  const { database: db, organisationId } = scope;
  if (change.allowed) {
    const [, saved] = await db.batch([
      scope.prepareMutationFence(),
      db
        .prepare(
          `INSERT INTO outside_app_permission (organisation_id, allowed_by_user_id, allowed_at)
           VALUES (?, ?, ?) ON CONFLICT (organisation_id) DO NOTHING`,
        )
        .bind(organisationId, change.userId, change.now),
    ]);
    return { changed: (saved?.meta.changes ?? 0) > 0, ended: 0 };
  }
  // The end of the allow ends each connection: a later allow starts with none.
  const [, removed, ended] = await db.batch([
    scope.prepareMutationFence(),
    db
      .prepare("DELETE FROM outside_app_permission WHERE organisation_id = ?")
      .bind(organisationId),
    db
      .prepare("DELETE FROM outside_app_connection WHERE organisation_id = ?")
      .bind(organisationId),
  ]);
  return {
    changed: (removed?.meta.changes ?? 0) > 0,
    ended: ended?.meta.changes ?? 0,
  };
}

/**
 * The connection of a person and an app after a sign-in. `isNew` is false for
 * one that was there before. Null: the Organisation does not allow outside
 * apps now.
 */
export async function openConnection(
  scope: OrganisationExecutionScope,
  connection: Readonly<{
    personId: PersonId;
    userId: UserId;
    app: OutsideAppId;
    now: number;
  }>,
): Promise<Readonly<{ connectionId: ConnectionId; isNew: boolean }> | null> {
  const { database: db, organisationId } = scope;
  const { personId, userId, app, now } = connection;
  const newId = newConnectionId();
  const [, , opened] = await db.batch<{ connectionId: unknown }>([
    scope.prepareMutationFence(),
    // A connection that ended by time does not come back with its old tokens.
    db
      .prepare(
        `DELETE FROM outside_app_connection
         WHERE organisation_id = ? AND person_id = ? AND app = ?
           AND (last_active_at < ? OR user_id <> ?)`,
      )
      .bind(organisationId, personId, app, idleBefore(now), userId),
    db
      .prepare(
        `INSERT INTO outside_app_connection (
           organisation_id, connection_id, person_id, user_id, app,
           connected_at, last_active_at, reads_used
         ) SELECT organisation_id, ?, ?, ?, ?, ?, ?, '{}'
             FROM outside_app_permission WHERE organisation_id = ?
         ON CONFLICT (organisation_id, person_id, app)
           DO UPDATE SET last_active_at = excluded.last_active_at
         RETURNING connection_id AS connectionId`,
      )
      .bind(newId, personId, userId, app, now, now, organisationId),
  ]);
  const id = opened?.results[0]?.connectionId;
  return isConnectionId(id) ? { connectionId: id, isNew: id === newId } : null;
}

/** The live connections, the newest first. Null: those of each person. */
export async function listConnections(
  db: OrganisationQuerySource,
  organisationId: OrganisationId,
  personId: string | null,
  now: number,
): Promise<readonly OutsideAppConnection[]> {
  const { results } = await db
    .prepare(
      `SELECT connection_id AS connectionId, person_id AS personId, app,
              connected_at AS connectedAt, reads_used AS readsUsed
         FROM outside_app_connection
        WHERE organisation_id = ? AND last_active_at >= ?
          AND (? IS NULL OR person_id = ?)
        ORDER BY connected_at DESC, connection_id`,
    )
    .bind(organisationId, idleBefore(now), personId, personId)
    .all<Record<string, unknown>>();
  return results.flatMap((row) =>
    isConnectionId(row.connectionId) && isOutsideAppId(row.app)
      ? [
          {
            connectionId: row.connectionId,
            personId: String(row.personId),
            app: row.app,
            connectedAt: Number(row.connectedAt),
            readsUsed: readsUsedOf(row.readsUsed),
          },
        ]
      : [],
  );
}

/** Ends one connection. A connection that ended already stays ended. */
export async function endConnection(
  scope: OrganisationExecutionScope,
  connectionId: ConnectionId,
): Promise<void> {
  const { database: db, organisationId } = scope;
  await db.batch([
    scope.prepareMutationFence(),
    db
      .prepare(
        "DELETE FROM outside_app_connection WHERE organisation_id = ? AND connection_id = ?",
      )
      .bind(organisationId, connectionId),
  ]);
}

/** The removal of a member ends the connections of the member in its batch. */
export function prepareMemberConnectionsEnd(
  db: OrganisationQuerySource,
  organisationId: OrganisationId,
  userId: UserId,
): D1PreparedStatement {
  return db
    .prepare(
      "DELETE FROM outside_app_connection WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(organisationId, userId);
}

/**
 * The archive of an Organisation ends each connection and the allow in its
 * batch, so a restored Organisation starts with none.
 */
export function prepareArchivedOrganisationOutsideAppsEnd(
  db: OrganisationQuerySource,
  input: Readonly<{ organisationId: OrganisationId; guard: RowGuard }>,
): readonly D1PreparedStatement[] {
  const { organisationId, guard } = input;
  return [
    `DELETE FROM outside_app_connection WHERE organisation_id = ? AND ${guard.sql}`,
    `DELETE FROM outside_app_permission WHERE organisation_id = ? AND ${guard.sql}`,
  ].map((sql) => db.prepare(sql).bind(organisationId, ...guard.bindings));
}

/** The daily pass removes the rows of the connections that ended by time. */
export async function deleteIdleConnections(
  scope: OrganisationExecutionScope,
  now: number,
): Promise<void> {
  await scope.database
    .prepare(
      "DELETE FROM outside_app_connection WHERE organisation_id = ? AND last_active_at < ?",
    )
    .bind(scope.organisationId, idleBefore(now))
    .run();
}

/** Records the reads of a call. A read that it records again soon writes nothing. */
export async function recordReadUse(
  scope: OrganisationExecutionScope,
  connection: CalledConnection,
  tool: string,
  now: number,
): Promise<void> {
  if (now - (connection.readsUsed[tool] ?? 0) < USE_RECORD_MS) return;
  await scope.database
    .prepare(
      `UPDATE outside_app_connection
          SET last_active_at = MAX(last_active_at, ?),
              reads_used = json_set(reads_used, ?, ?)
        WHERE organisation_id = ? AND connection_id = ?`,
    )
    .bind(
      now,
      `$."${tool}"`,
      now,
      scope.organisationId,
      connection.connectionId,
    )
    .run();
}

/** A connection as a call needs it, with the live member behind it. */
export type CalledConnection = Readonly<{
  connectionId: ConnectionId;
  app: OutsideAppId;
  readsUsed: ReadsUsed;
}>;

/** The columns of `connectionCallRead`. Each is null when its row is not there. */
export type ConnectionCallRow = Readonly<{
  connectionId: unknown;
  app: unknown;
  readsUsed: unknown;
  organisationName: unknown;
}> &
  Readonly<Record<string, unknown>>;

/**
 * The connection of a call with the allow of the Organisation and the member
 * as they are now, in the one statement of the placement fence. The row has
 * no connection id when one of them is not there.
 */
export function connectionCallRead(
  connectionId: ConnectionId,
  now: number,
): FencedRead {
  return {
    // Each column has its name: SQLite gives a column of a nested join another.
    columns: `connection.connection_id AS connectionId, connection.app AS app,
            connection.reads_used AS readsUsed,
            organisation.name AS organisationName,
            membership.organisation_id AS organisationId,
            membership.user_id AS userId, membership.person_id AS personId,
            membership.role AS role, membership.status AS status,
            membership.created_at AS createdAt`,
    join: `(outside_app_connection AS connection
         JOIN outside_app_permission AS permission
           ON permission.organisation_id = connection.organisation_id
         JOIN organisation
           ON organisation.organisation_id = connection.organisation_id
          AND organisation.status = 'active'
         JOIN service_role_grant AS membership
           ON membership.organisation_id = connection.organisation_id
          AND membership.user_id = connection.user_id
          AND membership.person_id = connection.person_id
          AND membership.status = 'active')
         ON connection.organisation_id = placement.organisation_id
        AND connection.connection_id = ? AND connection.last_active_at >= ?`,
    binds: [connectionId, idleBefore(now)],
  };
}

export function calledConnectionOf(
  row: ConnectionCallRow,
): CalledConnection | null {
  return isConnectionId(row.connectionId) && isOutsideAppId(row.app)
    ? {
        connectionId: row.connectionId,
        app: row.app,
        readsUsed: readsUsedOf(row.readsUsed),
      }
    : null;
}
