import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import {
  parseTerminalAssignment,
  terminalTargetDeviceId,
  type TerminalAssignment,
  type TerminalRetirementReason,
} from "@kiji-kinetics/commerce-contracts";

import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";

type TerminalAssignmentError = Readonly<{
  code:
    | "terminal_assignment_not_found"
    | "terminal_assignment_corrupt"
    | "terminal_assignment_conflict";
}>;

export async function readActiveTerminalAssignment(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  pantryLocationId: string,
): Promise<Result<TerminalAssignment, TerminalAssignmentError>> {
  const row = await db
    .prepare(
      `SELECT assignment_json AS assignmentJson
     FROM cafe_terminal_assignment
     WHERE organisation_id = ? AND pantry_location_id = ? AND state = 'active'`,
    )
    .bind(organisationId, pantryLocationId)
    .first<Readonly<{ assignmentJson: string }>>();
  return row === null
    ? { ok: false, error: { code: "terminal_assignment_not_found" } }
    : parseStoredAssignment(row.assignmentJson);
}

export async function listActiveTerminalAssignments(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<readonly Result<TerminalAssignment, TerminalAssignmentError>[]> {
  const rows = await db
    .prepare(
      `SELECT assignment_json AS assignmentJson
     FROM cafe_terminal_assignment
     WHERE organisation_id = ? AND state = 'active'
     ORDER BY pantry_location_id ASC`,
    )
    .bind(organisationId)
    .all<Readonly<{ assignmentJson: string }>>();
  return (rows.results ?? []).map((row) =>
    parseStoredAssignment(row.assignmentJson),
  );
}

export async function readTerminalAssignmentRevision(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  assignmentId: string,
  revision: number,
): Promise<Result<TerminalAssignment, TerminalAssignmentError>> {
  const row = await db
    .prepare(
      `SELECT assignment_json AS assignmentJson
     FROM cafe_terminal_assignment
     WHERE organisation_id = ? AND assignment_id = ? AND revision = ?`,
    )
    .bind(organisationId, assignmentId, revision)
    .first<Readonly<{ assignmentJson: string }>>();
  return row === null
    ? { ok: false, error: { code: "terminal_assignment_not_found" } }
    : parseStoredAssignment(row.assignmentJson);
}

export async function activateTerminalAssignment(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    assignment: TerminalAssignment;
    now: number;
  }>,
): Promise<Result<TerminalAssignment, TerminalAssignmentError>> {
  const { assignment } = input;
  if (assignment.state.kind !== "active") {
    return { ok: false, error: { code: "terminal_assignment_conflict" } };
  }
  const statements = [
    input.db
      .prepare(
        `UPDATE cafe_terminal_assignment
       SET state = 'retired',
           assignment_json = json_set(assignment_json, '$.state', json(?))
       WHERE organisation_id = ? AND pantry_location_id = ? AND state = 'active'
         AND assignment_id <> ?`,
      )
      .bind(
        retiredState("replaced", input.now),
        input.organisationId,
        assignment.pantryLocationId,
        assignment.assignmentId,
      ),
    input.db
      .prepare(
        `INSERT INTO cafe_terminal_assignment (
         organisation_id, assignment_id, merchant_id, pantry_location_id,
         provider_location_id, device_id, target_kind, environment,
         revision, state, assignment_json, recorded_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
       ON CONFLICT (organisation_id, assignment_id, revision) DO UPDATE SET
         state = 'active',
         assignment_json = excluded.assignment_json`,
      )
      .bind(
        input.organisationId,
        assignment.assignmentId,
        assignment.merchantId,
        assignment.pantryLocationId,
        assignment.providerLocationId,
        terminalTargetDeviceId(assignment.target),
        assignment.target.kind,
        assignment.account.environment,
        assignment.revision,
        JSON.stringify(assignment),
        input.now,
      ),
  ];
  await input.db.batch(statements);
  return readActiveTerminalAssignment(
    input.db,
    input.organisationId,
    assignment.pantryLocationId,
  );
}

export async function retireTerminalAssignment(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    assignmentId: string;
    revision: number;
    reason: TerminalRetirementReason;
    now: number;
  }>,
): Promise<boolean> {
  const result = await input.db
    .prepare(
      `UPDATE cafe_terminal_assignment
     SET state = 'retired',
         assignment_json = json_set(assignment_json, '$.state', json(?))
     WHERE organisation_id = ? AND assignment_id = ? AND revision = ? AND state = 'active'`,
    )
    .bind(
      retiredState(input.reason, input.now),
      input.organisationId,
      input.assignmentId,
      input.revision,
    )
    .run();
  return (result.meta?.changes ?? 0) > 0;
}

function retiredState(reason: TerminalRetirementReason, now: number): string {
  return JSON.stringify({
    kind: "retired",
    reason,
    retiredAt: new Date(now).toISOString(),
  });
}

function parseStoredAssignment(
  raw: string,
): Result<TerminalAssignment, TerminalAssignmentError> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    return { ok: false, error: { code: "terminal_assignment_corrupt" } };
  }
  const parsed = parseTerminalAssignment(decoded);
  return parsed.ok
    ? { ok: true, value: parsed.value }
    : { ok: false, error: { code: "terminal_assignment_corrupt" } };
}
