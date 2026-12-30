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

export const IDLE_CONNECTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1_000;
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

export type CalledConnection = Readonly<{
  connectionId: ConnectionId;
  app: OutsideAppId;
  readsUsed: ReadsUsed;
}>;

export type ConnectionCallRow = Readonly<{
  connectionId: unknown;
  app: unknown;
  readsUsed: unknown;
  organisationName: unknown;
}> &
  Readonly<Record<string, unknown>>;

export function connectionCallRead(
  connectionId: ConnectionId,
  now: number,
): FencedRead {
  return {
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
