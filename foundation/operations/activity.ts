import type { RequestAuthority } from "@kiji-kinetics/contracts";
import { encodeContextVisibility } from "@kiji-kinetics/authority/authorization/access-grants/visibility";
import { sourceReaderForAuthority } from "@kiji-kinetics/authority/policy/information-flow/source-readers";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId, PersonId } from "@kiji-kinetics/kernel/ids";
import { isNonNegativeInteger, sha256Hex } from "@kiji-kinetics/std";
import type { ControlRole } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { OperationSubject } from "./operation";

/**
 * The activity of an Organisation (FND-12): the table `activity` of the
 * regional D1. One line is one change that a person, an agent or a workflow
 * asked for: an operation, or an agent tool call that is not a read. A line
 * holds names of the operation list and the tool list, a status, ids and
 * times. It holds no text of a person, of a model or of a record, so a new
 * column must not either (FND-07).
 */

/**
 * - `unknown`: the step started and no outcome is recorded, so the change
 *   possibly happened.
 * - `done`: the change happened.
 * - `staged`: a person or a time must come first.
 * - `failed`: nothing changed.
 */
export const ACTIVITY_STATUSES = [
  "unknown",
  "done",
  "staged",
  "failed",
] as const;
export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];

/** The effects of a tool that is not a read, as `ToolEffect` names them. */
const ACTIVITY_EFFECTS = [
  "receipt",
  "proposal",
  "draft",
  "scheduled",
  "surface",
] as const;
export type ActivityEffect = (typeof ACTIVITY_EFFECTS)[number];

/** What the id of a reference names, for a later read. */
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
  /** The record that the change made, when only the outcome names it. */
  subject?: OperationSubject;
}>;

/** How the change was asked for. */
const ACTIVITY_CALLERS = ["page", "voice", "agent", "workflow"] as const;
export type ActivityCaller = (typeof ACTIVITY_CALLERS)[number];

/** The turn of an agent that made the call. */
export type ActivityTurn = Readonly<{
  caseId: string;
  sessionId: string;
  turnId: string;
  callId: string;
  /** The Code Mode execution of a call that a script made. */
  executionId: string | null;
}>;

type ActivityStart = Readonly<{
  scope: OrganisationExecutionScope;
  /** The same call gives the same key, so it writes one line. */
  key: readonly string[];
  caller: ActivityCaller;
  /** The person who acts, or for whom the agent acts. */
  personId: string | null;
  /** The reader of the line under the rule of the Case journal. */
  readerKey: string;
  what:
    | Readonly<{ kind: "tool"; tool: string; effect: ActivityEffect }>
    | Readonly<{
        kind: "operation";
        operation: string;
        subject: OperationSubject;
        /** The lowest role that may read the subject, and so the line. */
        readRole: ControlRole;
      }>;
  turn: ActivityTurn | null;
}>;

export type ActivityLine = Readonly<{
  activityId: string;
  caller: ActivityCaller;
  personId: string | null;
  /** The operation or the tool of the line. */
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

/** The most lines that one read returns. */
const ACTIVITY_READ_LIMIT = 50;
/** The lines that each step of a Portal chat gets of its own chat. */
export const ACTIVITY_PROMPT_LINES = 20;
/** A line stays this long after its step started. */
export const ACTIVITY_RETENTION_MS = 90 * 24 * 60 * 60 * 1_000;
/** One daily pass deletes at most this many lines of one Organisation. */
const ACTIVITY_DELETE_PAGE = 1_000;

const COLUMNS = `activity_id AS activityId, caller, person_id AS personId,
  operation, tool, effect, subject_type AS subjectType, subject_id AS subjectId,
  status, ref_kind AS refKind, ref_id AS refId, case_id AS caseId,
  session_id AS sessionId, turn_id AS turnId, call_id AS callId,
  execution_id AS executionId, started_at AS startedAt, settled_at AS settledAt`;

/** The reader key of the lines that a turn of this authority writes and reads. */
export function activityReaderKey(authority: RequestAuthority): string {
  return encodeContextVisibility(sourceReaderForAuthority(authority));
}

/** The reader of the lines that a person writes on a page: that person. */
export function personReaderKey(personId: PersonId): string {
  return encodeContextVisibility({ kind: "person", personId });
}

export async function activityIdOf(key: readonly string[]): Promise<string> {
  return `act_${(await sha256Hex(JSON.stringify(key))).slice(0, 32)}`;
}

/**
 * Writes the line of a step that starts, with the status `unknown`, and
 * returns the function that writes its outcome. A step that runs again after
 * a lost process has the same id: the first line stays.
 */
export async function beginActivity(
  start: ActivityStart,
  now: () => number = Date.now,
): Promise<
  Readonly<{
    activityId: string;
    settle: (outcome: ActivityOutcome) => Promise<void>;
  }>
> {
  const { scope } = start;
  const activityId = await insertActivity(start, "unknown", now());
  return {
    activityId,
    settle: (outcome) => settleActivity(scope, activityId, outcome, now()),
  };
}

/** Writes the line of a step whose outcome is known, in one statement. */
export async function recordActivity(
  start: ActivityStart,
  status: Exclude<ActivityStatus, "unknown">,
  now: number,
): Promise<void> {
  await insertActivity(start, status, now);
}

/** A step that is there already keeps its line. */
async function insertActivity(
  start: ActivityStart,
  status: ActivityStatus,
  now: number,
): Promise<string> {
  const { scope, turn, what } = start;
  const activityId = await activityIdOf(start.key);
  const operation = what.kind === "operation" ? what : null;
  const tool = what.kind === "tool" ? what : null;
  await scope.database
    .prepare(
      `INSERT INTO activity (
         organisation_id, activity_id, caller, person_id, reader_key, read_role,
         operation, tool, effect, subject_type, subject_id, case_id, session_id,
         turn_id, call_id, execution_id, status, started_at, settled_at
       ) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15,
                ?16, ?17, ?18, ?19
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
    )
    .run();
  return activityId;
}

/**
 * Writes the outcome of a line. A line that says `done` keeps it: a step that
 * runs again and fails does not undo the first outcome. A line that says
 * `staged` changes when its decision ends.
 */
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

/** The roles whose records a person with this role may read. */
function readableRoles(role: ControlRole): readonly ControlRole[] {
  return ROLE_ORDER.slice(0, ROLE_ORDER.indexOf(role) + 1);
}

type ActivityFilter = Readonly<{
  db: OrganisationDatabase;
  organisationId: OrganisationId;
  /** The reader of the turn that asks. */
  readerKey: string;
  /**
   * Also the lines of other people and agents whose subject this role may
   * read. Null: only the lines of the reader itself.
   */
  role: ControlRole | null;
  /** Only the lines of this Case. Null: each Case, and the pages. */
  caseId: string | null;
  status?: ActivityStatus | null;
  /** An activity id, or the id of a reference. */
  id?: string | null;
  /** Only the lines of one record. */
  subject?: OperationSubject | null;
  personId?: string | null;
  since?: number | null;
  until?: number | null;
  /** False leaves out the commands to a page, which save nothing. */
  pageCommands?: boolean;
  /** Leaves out the lines that this Session wrote. */
  exceptSessionId?: string | null;
  limit: number;
}>;

/** The lines that the reader may see, newest first. It writes nothing. */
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
    )
    .all<Record<string, unknown>>();
  return (rows.results ?? []).flatMap((row) => {
    const line = parseActivityLine(row);
    return line === null ? [] : [line];
  });
}

/** The statement that deletes the lines of one Case, for the erase of a chat. */
export function deleteCaseActivityStatement(
  db: OrganisationDatabase,
  organisationId: string,
  caseId: string,
): D1PreparedStatement {
  return db
    .prepare("DELETE FROM activity WHERE organisation_id = ? AND case_id = ?")
    .bind(organisationId, caseId);
}

/**
 * Deletes the lines of the Organisation that are older than 90 days, oldest
 * first. The daily pass of the Organisation calls it. With no line that old,
 * it reads an index and writes nothing.
 */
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
