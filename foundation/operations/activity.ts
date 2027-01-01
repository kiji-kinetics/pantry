import type { RequestAuthority } from "@kiji-kinetics/contracts";
import { encodeContextVisibility } from "@kiji-kinetics/authority/authorization/access-grants/visibility";
import { sourceReaderForAuthority } from "@kiji-kinetics/authority/policy/information-flow/source-readers";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId, PersonId } from "@kiji-kinetics/kernel/ids";
import { isNonNegativeInteger, sha256Hex } from "@kiji-kinetics/std";
import type { ControlRole } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { OperationSubject } from "./operation";

export const ACTIVITY_STATUSES = [
  "unknown",
  "done",
  "staged",
  "failed",
] as const;
export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];

const ACTIVITY_EFFECTS = [
  "receipt",
  "proposal",
  "draft",
  "scheduled",
  "surface",
] as const;
export type ActivityEffect = (typeof ACTIVITY_EFFECTS)[number];

export const ACTIVITY_REFERENCE_KINDS = [
  "receipt",
  "commerce_action",
  "draft",
  "proposal",
  "job",
  "effect",
  "decision",
] as const;
export type ActivityReference = Readonly<{
  kind: (typeof ACTIVITY_REFERENCE_KINDS)[number];
  id: string;
}>;

export type ActivityOutcome = Readonly<{
  status: ActivityStatus;
  reference: ActivityReference | null;
  subject?: OperationSubject;
}>;

const ACTIVITY_CALLERS = ["page", "voice", "agent", "workflow"] as const;
export type ActivityCaller = (typeof ACTIVITY_CALLERS)[number];

export type ActivityTurn = Readonly<{
  caseId: string;
  sessionId: string;
  turnId: string;
  callId: string;
  executionId: string | null;
}>;

type ActivityStart = Readonly<{
  scope: OrganisationExecutionScope;
  key: readonly string[];
  caller: ActivityCaller;
  personId: string | null;
  screenName?: string | null;
  readerKey: string;
  what:
    | Readonly<{ kind: "tool"; tool: string; effect: ActivityEffect }>
    | Readonly<{
        kind: "operation";
        operation: string;
        subject: OperationSubject;
        readRole: ControlRole | null;
      }>;
  turn: ActivityTurn | null;
}>;

export type ActivityLine = Readonly<{
  activityId: string;
  caller: ActivityCaller;
  personId: string | null;
  screenName: string | null;
  operation: string | null;
  tool: string | null;
  effect: ActivityEffect | null;
  subject: OperationSubject | null;
  status: ActivityStatus;
  reference: ActivityReference | null;
  turn: ActivityTurn | null;
  startedAt: number;
  settledAt: number | null;
}>;

const ACTIVITY_READ_LIMIT = 50;
export const ACTIVITY_PROMPT_LINES = 20;
export const ACTIVITY_RETENTION_MS = 90 * 24 * 60 * 60 * 1_000;
const ACTIVITY_DELETE_PAGE = 1_000;

const COLUMNS = `activity_id AS activityId, caller, person_id AS personId,
  screen_name AS screenName, operation, tool, effect, subject_type AS subjectType, subject_id AS subjectId,
  status, ref_kind AS refKind, ref_id AS refId, case_id AS caseId,
  session_id AS sessionId, turn_id AS turnId, call_id AS callId,
  execution_id AS executionId, started_at AS startedAt, settled_at AS settledAt`;

export function activityReaderKey(authority: RequestAuthority): string {
  return encodeContextVisibility(sourceReaderForAuthority(authority));
}

export function personReaderKey(personId: PersonId): string {
  return encodeContextVisibility({ kind: "person", personId });
}

export async function activityIdOf(key: readonly string[]): Promise<string> {
  return `act_${(await sha256Hex(JSON.stringify(key))).slice(0, 32)}`;
}

export async function beginActivity(
  start: ActivityStart,
  now: () => number = Date.now,
): Promise<
  Readonly<{
    activityId: string;
    isNew: boolean;
    settle: (outcome: ActivityOutcome) => Promise<void>;
  }>
> {
  const { scope } = start;
  const { activityId, isNew } = await insertActivity(start, "unknown", now());
  return {
    activityId,
    isNew,
    settle: (outcome) => settleActivity(scope, activityId, outcome, now()),
  };
}

export async function recordActivity(
  start: ActivityStart,
  status: Exclude<ActivityStatus, "unknown">,
  now: number,
): Promise<void> {
  await insertActivity(start, status, now);
}

async function insertActivity(
  start: ActivityStart,
  status: ActivityStatus,
  now: number,
): Promise<Readonly<{ activityId: string; isNew: boolean }>> {
  const { scope, turn, what } = start;
  const activityId = await activityIdOf(start.key);
  const operation = what.kind === "operation" ? what : null;
  const tool = what.kind === "tool" ? what : null;
  const inserted = await scope.database
    .prepare(
      `INSERT INTO activity (
         organisation_id, activity_id, caller, person_id, reader_key, read_role,
         operation, tool, effect, subject_type, subject_id, case_id, session_id,
         turn_id, call_id, execution_id, status, started_at, settled_at,
         screen_name
       ) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15,
                ?16, ?17, ?18, ?19, ?23
       WHERE EXISTS (SELECT 1 FROM organisation_placement
         WHERE organisation_id = ?1 AND placement_epoch = ?20
           AND placement_cell_id = ?21 AND fence_token = ?22
           AND status = 'active')
       ON CONFLICT (organisation_id, activity_id) DO NOTHING`,
    )
    .bind(
      scope.organisationId,
      activityId,
      start.caller,
      start.personId,
      start.readerKey,
      operation?.readRole ?? null,
      operation?.operation ?? null,
      tool?.tool ?? null,
      tool?.effect ?? null,
      operation?.subject.type ?? null,
      operation?.subject.id ?? null,
      turn?.caseId ?? null,
      turn?.sessionId ?? null,
      turn?.turnId ?? null,
      turn?.callId ?? null,
      turn?.executionId ?? null,
      status,
      now,
      status === "unknown" ? null : now,
      scope.placement.placementEpoch,
      scope.placement.placementCellId,
      scope.fenceToken,
      start.screenName ?? null,
    )
    .run();
  return { activityId, isNew: inserted.meta.changes > 0 };
}

export async function reopenFailedActivity(
  { database, organisationId }: OrganisationExecutionScope,
  activityId: string,
): Promise<boolean> {
  const reopened = await database
    .prepare(
      `UPDATE activity SET status = 'unknown', settled_at = NULL
        WHERE organisation_id = ? AND activity_id = ? AND status = 'failed'`,
    )
    .bind(organisationId, activityId)
    .run();
  return reopened.meta.changes > 0;
}

export async function settleActivity(
  scope: OrganisationExecutionScope,
  activityId: string,
  outcome: ActivityOutcome,
  now: number,
): Promise<void> {
  await scope.database
    .prepare(
      `UPDATE activity
          SET status = ?1, ref_kind = coalesce(?2, ref_kind),
              ref_id = coalesce(?3, ref_id),
              subject_id = coalesce(?4, subject_id),
              settled_at = max(?5, started_at)
        WHERE organisation_id = ?6 AND activity_id = ?7
          AND (status = 'unknown'
            OR (status = 'failed' AND ?1 <> 'unknown')
            OR (status = 'staged' AND ?1 <> 'staged')
            OR ?1 = 'done')
          AND EXISTS (SELECT 1 FROM organisation_placement
            WHERE organisation_id = ?6 AND placement_epoch = ?8
              AND placement_cell_id = ?9 AND fence_token = ?10
              AND status = 'active')`,
    )
    .bind(
      outcome.status,
      outcome.reference?.kind ?? null,
      outcome.reference?.id ?? null,
      outcome.subject?.id ?? null,
      now,
      scope.organisationId,
      activityId,
      scope.placement.placementEpoch,
      scope.placement.placementCellId,
      scope.fenceToken,
    )
    .run();
}

const ROLE_ORDER = ["viewer", "operator", "admin", "owner"] as const;

function readableRoles(role: ControlRole): readonly ControlRole[] {
  return ROLE_ORDER.slice(0, ROLE_ORDER.indexOf(role) + 1);
}

type ActivityFilter = Readonly<{
  db: OrganisationDatabase;
  organisationId: OrganisationId;
  readerKey: string;
  role: ControlRole | null;
  caseId: string | null;
  status?: ActivityStatus | null;
  id?: string | null;
  subject?: OperationSubject | null;
  operation?: string | null;
  personId?: string | null;
  since?: number | null;
  until?: number | null;
  pageCommands?: boolean;
  exceptSessionId?: string | null;
  limit: number;
}>;

export async function listActivity(
  filter: ActivityFilter,
): Promise<readonly ActivityLine[]> {
  const limit = Math.min(Math.max(1, filter.limit), ACTIVITY_READ_LIMIT);
  const roles = filter.role === null ? [] : readableRoles(filter.role);
  const rows = await filter.db
    .prepare(
      `SELECT ${COLUMNS} FROM activity
        WHERE organisation_id = ?1
          AND (reader_key = ?2
            OR read_role IN (SELECT value FROM json_each(?3)))
          AND (?4 IS NULL OR case_id = ?4)
          AND (?5 IS NULL OR status = ?5)
          AND (?6 IS NULL OR activity_id = ?6 OR ref_id = ?6)
          AND (?7 IS NULL OR subject_type = ?7)
          AND (?8 IS NULL OR subject_id = ?8)
          AND (?9 IS NULL OR person_id = ?9)
          AND (?10 IS NULL OR started_at >= ?10)
          AND (?11 IS NULL OR started_at <= ?11)
          AND (?12 = 1 OR effect IS NULL OR effect <> 'surface')
          AND (?13 IS NULL OR session_id IS NULL OR session_id <> ?13)
          AND (?15 IS NULL OR operation = ?15)
        ORDER BY started_at DESC, activity_id DESC
        LIMIT ?14`,
    )
    .bind(
      filter.organisationId,
      filter.readerKey,
      JSON.stringify(roles),
      filter.caseId,
      filter.status ?? null,
      filter.id ?? null,
      filter.subject?.type ?? null,
      filter.subject?.id ?? null,
      filter.personId ?? null,
      filter.since ?? null,
      filter.until ?? null,
      filter.pageCommands === false ? 0 : 1,
      filter.exceptSessionId ?? null,
      limit,
      filter.operation ?? null,
    )
    .all<Record<string, unknown>>();
  return (rows.results ?? []).flatMap((row) => {
    const line = parseActivityLine(row);
    return line === null ? [] : [line];
  });
}

export function deleteCaseActivityStatement(
  db: OrganisationDatabase,
  organisationId: string,
  caseId: string,
): D1PreparedStatement {
  return db
    .prepare("DELETE FROM activity WHERE organisation_id = ? AND case_id = ?")
    .bind(organisationId, caseId);
}

export async function deleteOldActivity(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    now: number;
  }>,
): Promise<void> {
  await input.db
    .prepare(
      `DELETE FROM activity
        WHERE organisation_id = ?1 AND activity_id IN (
          SELECT activity_id FROM activity
           WHERE organisation_id = ?1 AND started_at < ?2
           ORDER BY started_at LIMIT ?3)`,
    )
    .bind(
      input.organisationId,
      input.now - ACTIVITY_RETENTION_MS,
      ACTIVITY_DELETE_PAGE,
    )
    .run();
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function parseActivityLine(row: Record<string, unknown>): ActivityLine | null {
  const caller = ACTIVITY_CALLERS.find((entry) => entry === row.caller);
  const status = ACTIVITY_STATUSES.find((entry) => entry === row.status);
  const effect = ACTIVITY_EFFECTS.find((entry) => entry === row.effect) ?? null;
  const refKind = ACTIVITY_REFERENCE_KINDS.find(
    (entry) => entry === row.refKind,
  );
  const refId = text(row.refId);
  const subjectType = text(row.subjectType);
  const caseId = text(row.caseId);
  const sessionId = text(row.sessionId);
  const turnId = text(row.turnId);
  const callId = text(row.callId);
  if (
    typeof row.activityId !== "string" ||
    caller === undefined ||
    status === undefined ||
    !isNonNegativeInteger(row.startedAt)
  )
    return null;
  return {
    activityId: row.activityId,
    caller,
    personId: text(row.personId),
    screenName: text(row.screenName),
    operation: text(row.operation),
    tool: text(row.tool),
    effect,
    subject:
      subjectType === null
        ? null
        : { type: subjectType, id: text(row.subjectId) },
    status,
    reference:
      refKind !== undefined && refId !== null
        ? { kind: refKind, id: refId }
        : null,
    turn:
      caseId === null ||
      sessionId === null ||
      turnId === null ||
      callId === null
        ? null
        : {
            caseId,
            sessionId,
            turnId,
            callId,
            executionId: text(row.executionId),
          },
    startedAt: row.startedAt,
    settledAt: isNonNegativeInteger(row.settledAt) ? row.settledAt : null,
  };
}
