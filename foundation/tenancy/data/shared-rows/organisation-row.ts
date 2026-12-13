/**
 * The `organisation` row (Refactor 12). It is in both baselines, and this
 * module holds every write of it. See docs/history/refactor-12.md.
 *
 * - Onboarding and a Slack install write both copies in the same request.
 * - The regional row is the record of name, status and plan. A rename, an
 *   archive, a restore, a deletion, a purge and a plan move (Plan 112) write
 *   it in their fenced batch, and the same request then copies name, status
 *   and plan to the global row (`copyOrganisationRowToDirectory`). If that copy fails, the scheduled
 *   onboarding run copies it (`publishOrganisationDirectoryRow`): the copies
 *   differ for at most one run, 15 minutes.
 * - A move provisions the row in the target cell (regional-move.ts) before
 *   the copy of the other rows, and cleanup blanks it in the old cell.
 */
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type {
  GlobalDatabase,
  OrganisationDatabase,
} from "@kiji-kinetics/kernel/database-handles";
import { newRequestId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationBootstrapReservation } from "../control-plane";
import type { OrganisationQuerySource, QuerySource } from "../query-source";

/** A condition that the statement joins with AND, and its values. */
export type RowGuard = Readonly<{
  sql: string;
  bindings: readonly unknown[];
}>;

type OrganisationRow = {
  readonly name: unknown;
  readonly status: unknown;
  readonly plan: unknown;
  readonly plan_changed_at: unknown;
  readonly plan_changed_by_user_id: unknown;
};

/**
 * The global directory keeps a copy of each Organisation's row. Handle
 * allocation reads it, and so do the jobs that list every Organisation and
 * the chat rule of its plan (Plan 112). A rename, an archive, a restore, a
 * deletion, a purge and a plan move write the regional row. This copies its
 * name, status and plan to the directory. It reads the current regional
 * values, so it is safe to repeat.
 */
export async function publishOrganisationDirectoryRow(input: {
  readonly directory: GlobalDatabase;
  readonly db: OrganisationDatabase;
  readonly organisationId: OrganisationId;
}): Promise<boolean> {
  const row = await input.db
    .withSession("first-primary")
    .prepare(
      "SELECT name, status, plan, plan_changed_at, plan_changed_by_user_id FROM organisation WHERE organisation_id = ?",
    )
    .bind(input.organisationId)
    .first<OrganisationRow>();
  if (
    row === null ||
    typeof row.name !== "string" ||
    typeof row.status !== "string" ||
    typeof row.plan !== "string" ||
    (row.plan_changed_at !== null && typeof row.plan_changed_at !== "number") ||
    (row.plan_changed_by_user_id !== null &&
      typeof row.plan_changed_by_user_id !== "string")
  )
    return false;
  // A purge also gives up the handle, which handle allocation reads here.
  const result = await input.directory
    .prepare(
      `UPDATE organisation
       SET name = ?, status = ?, plan = ?, plan_changed_at = ?, plan_changed_by_user_id = ?,
           organisation_handle = CASE WHEN ? = 'purged' THEN NULL ELSE organisation_handle END
       WHERE organisation_id = ?
         AND (name != ? OR status != ? OR plan != ? OR plan_changed_at IS NOT ?
           OR (? = 'purged' AND organisation_handle IS NOT NULL))`,
    )
    .bind(
      row.name,
      row.status,
      row.plan,
      row.plan_changed_at,
      row.plan_changed_by_user_id,
      row.status,
      input.organisationId,
      row.name,
      row.status,
      row.plan,
      row.plan_changed_at,
      row.status,
    )
    .run();
  return result.meta.changes === 1;
}

/**
 * The request's own copy of name and status after its regional commit. A
 * failure leaves the copy to the scheduled run; the regional row is the
 * record, so the request still succeeds.
 */
export async function copyOrganisationRowToDirectory(input: {
  readonly directory: GlobalDatabase;
  readonly db: OrganisationDatabase;
  readonly organisationId: OrganisationId;
}): Promise<void> {
  try {
    await publishOrganisationDirectoryRow(input);
  } catch (error) {
    traceWarn("organisation.directory_copy_deferred", {
      requestId: newRequestId(),
      organisation_id: input.organisationId,
      detail: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Onboarding writes this row in both databases. */
export function prepareBootstrapOrganisationRow(
  database: QuerySource,
  reservation: OrganisationBootstrapReservation,
  organisationName: string,
): D1PreparedStatement {
  return database
    .prepare(
      `INSERT OR IGNORE INTO organisation (
      organisation_id, organisation_handle, name, plan, created_at, status
    ) VALUES (?, ?, ?, 'beta', ?, 'active')`,
    )
    .bind(
      reservation.organisationId,
      reservation.organisationHandle,
      organisationName,
      reservation.createdAt,
    );
}

/** A Slack install writes this row in both databases. */
export function prepareSlackInstallOrganisationRow(
  db: QuerySource,
  input: Readonly<{
    organisationId: OrganisationId;
    teamName: string;
    now: number;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT OR IGNORE INTO organisation (
         organisation_id, name, plan, created_at, status
       ) VALUES (?, ?, 'beta', ?, 'active')`,
    )
    .bind(input.organisationId, input.teamName, input.now);
}

/** An install that predates onboarding writes the regional row. */
export function prepareInstallOrganisationRow(
  db: OrganisationQuerySource,
  input: Readonly<{
    organisationId: OrganisationId;
    name: string;
    createdAt: number;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT OR IGNORE INTO organisation (organisation_id, name, plan, created_at, status)
         VALUES (?, ?, 'beta', ?, 'active')`,
    )
    .bind(input.organisationId, input.name, input.createdAt);
}

/**
 * A repeat install renames and reactivates the regional row, under the
 * guard that the Organisation is in use (Refactor 15).
 */
export function prepareInstallOrganisationRename(
  db: OrganisationQuerySource,
  input: Readonly<{
    organisationId: OrganisationId;
    name: string;
    guard: RowGuard;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation
         SET name = ?, status = 'active'
         WHERE organisation_id = ? AND ${input.guard.sql}`,
    )
    .bind(input.name, input.organisationId, ...input.guard.bindings);
}

/**
 * The move of the regional row to another plan (Plan 112 phase 4), under the
 * placement guard of the request. The move keeps its time and the staff
 * member. A move to the plan that the row has changes nothing.
 */
export function prepareOrganisationPlanMove(
  db: OrganisationQuerySource,
  input: Readonly<{
    organisationId: OrganisationId;
    planId: string;
    userId: string;
    now: number;
    guard: RowGuard;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation SET plan = ?, plan_changed_at = ?, plan_changed_by_user_id = ?
       WHERE organisation_id = ? AND status = 'active' AND plan <> ? AND ${input.guard.sql}`,
    )
    .bind(
      input.planId,
      input.now,
      input.userId,
      input.organisationId,
      input.planId,
      ...input.guard.bindings,
    );
}

/** A rename of the regional row, under the lifecycle batch's guard. */
export function prepareOrganisationName(
  db: OrganisationQuerySource,
  input: Readonly<{
    organisationId: OrganisationId;
    name: string;
    guard: RowGuard;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation SET name = ? WHERE organisation_id = ? AND ${input.guard.sql}`,
    )
    .bind(input.name, input.organisationId, ...input.guard.bindings);
}

/** An archive (`deleted`) or a restore (`active`) of the regional row. */
export function prepareOrganisationStatus(
  db: OrganisationQuerySource,
  input: Readonly<{
    organisationId: OrganisationId;
    status: "active" | "deleted";
    guard: RowGuard;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation SET status = ? WHERE organisation_id = ? AND ${input.guard.sql}`,
    )
    .bind(input.status, input.organisationId, ...input.guard.bindings);
}

/**
 * An owner's deletion of an archived Organisation: the regional row loses its
 * name and stays `deleted` (archived) until its purge.
 */
export function prepareOrganisationDeletion(
  db: OrganisationQuerySource,
  input: Readonly<{
    organisationId: OrganisationId;
    guard: RowGuard;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation SET name = 'Deleted organisation', status = 'deleted' WHERE organisation_id = ? AND ${input.guard.sql}`,
    )
    .bind(input.organisationId, ...input.guard.bindings);
}

/**
 * The purge: the regional row loses its name and its handle, so that a new
 * Organisation can take the handle, and says `purged`. `deleted` then means
 * only an archived Organisation (or a blank row in a retired cell). The guard
 * is the purge batch's lifecycle move.
 */
export function prepareOrganisationPurge(
  db: OrganisationQuerySource,
  input: Readonly<{
    organisationId: OrganisationId;
    guard: RowGuard;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation
       SET name = 'Archived organisation', organisation_handle = NULL, status = 'purged'
       WHERE organisation_id = ? AND ${input.guard.sql}`,
    )
    .bind(input.organisationId, ...input.guard.bindings);
}

/** The old cell keeps a blank row after a move; its other rows are gone. */
export function prepareRetiredCellOrganisationRow(
  db: OrganisationQuerySource,
  organisationId: OrganisationId,
): D1PreparedStatement {
  return db
    .prepare(
      "UPDATE organisation SET name = '', organisation_handle = NULL, status = 'deleted' WHERE organisation_id = ?",
    )
    .bind(organisationId);
}
