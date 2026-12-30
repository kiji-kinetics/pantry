import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type {
  GlobalDatabase,
  OrganisationDatabase,
} from "@kiji-kinetics/kernel/database-handles";
import { newRequestId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationBootstrapReservation } from "../control-plane";
import type { OrganisationQuerySource, QuerySource } from "../query-source";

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
