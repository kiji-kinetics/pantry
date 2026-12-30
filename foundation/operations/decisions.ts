import type { ControlRole } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  OPERATION_DECISION_STATES,
  type OperationDecisionState,
} from "@kiji-kinetics/control-api";
import {
  assertNever,
  canonicalJson,
  isRecord,
  sha256Hex,
} from "@kiji-kinetics/std";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { ACTIVITY_RETENTION_MS } from "./activity";
import type { DecisionLevel, OperationFact } from "./operation";

/**
 * The operations that wait for a person (FND-12): the table
 * `operation_decision` of the regional D1. A row freezes the input of the
 * step. A person allows that exact input, and the server then runs it. The
 * row is the `operation` kind of the one read and the one decide call
 * (FND-06), not a second path.
 */

/**
 * Why a person must decide.
 *
 * - `level`: the operation asks a person when an agent acts.
 * - `policy`: the Organisation set the capability to `approval_required`.
 * - `flow`: the input can hold content that its new readers may not see, or
 *   text of a person outside the Organisation (FND-07).
 */
export type DecisionReason = "level" | "policy" | "flow";

/**
 * A process that is lost while it runs an allowed step leaves `allowed`, and
 * a read shows it as `unknown`.
 */
export type DecisionState = OperationDecisionState;

/** What each state means, in words for an agent. */
export const DECISION_MEANING: Readonly<Record<DecisionState, string>> = {
  waiting: "Waits for a person. Nothing changed yet.",
  allowed: "A person allowed it. Pantry runs the step now.",
  done: "A person allowed it, and the change happened.",
  refused:
    "A person allowed it, but Pantry refused the change. The code says why. Nothing changed.",
  unknown:
    "A person allowed it, but Pantry does not know if the change happened. Ask for the same step again with the same input: Pantry then finds the first outcome and makes no second change.",
  denied: "A person refused it. Nothing changed.",
  expired: "Nobody decided in time. Nothing changed.",
};

type AskerDecides = Readonly<{
  decider: "asker";
  /** Only this person decides. */
  askerPersonId: string;
}>;

type RoleDecides = Readonly<{ decider: "role"; askerPersonId: null }>;

/**
 * The person who asked allowed the content of the chat, and a person with
 * the role decides now (`passDecisionOn`).
 */
type PassedOn = Readonly<{
  decider: "role_after_asker";
  askerPersonId: null;
  requestedByPersonId: string;
  flow: string;
}>;

type DecisionStep = DecisionFacts & (AskerDecides | RoleDecides | PassedOn);

type DecisionFacts = Readonly<{
  decisionId: string;
  operation: string;
  input: unknown;
  facts: readonly OperationFact[];
  /** The digest of the operation, its input and the facts: the exact card. */
  digest: string;
  level: DecisionLevel;
  reason: DecisionReason;
  /** For whom the step was asked. Null: a run with no person. */
  requestedByPersonId: string | null;
  /** The flow context of the turn that asked, for the check after an allow. */
  flow: string | null;
  role: ControlRole;
  caseId: string | null;
  activityId: string;
  createdAt: number;
  expiresAt: number;
}>;

type DecidedBy = Readonly<{
  decidedAt: number;
  decidedByUserId: string;
}>;

export type DecisionIn<State extends DecisionState> =
  State extends DecisionState
    ? DecisionStep &
        Readonly<{ state: State }> &
        (State extends "waiting" | "expired" ? unknown : DecidedBy) &
        (State extends "refused"
          ? /** Why the step did not run after the allow. */
            Readonly<{ refusalCode: string }>
          : unknown)
    : never;

export type OperationDecision = DecisionIn<DecisionState>;

export type PassedOnDecision = DecisionIn<"waiting"> & PassedOn;

/** The person who asked is there now; another person needs a day. */
const ASKER_LIFETIME_MS = 60 * 60 * 1_000;
const ROLE_LIFETIME_MS = 24 * 60 * 60 * 1_000;

export function operationDigest(
  operation: string,
  input: unknown,
): Promise<string> {
  return sha256Hex(canonicalJson({ operation, input }));
}

/** The digest of a card: a new value on it makes a new digest. */
export function decisionDigest(
  step: Pick<OperationDecision, "operation" | "input" | "facts">,
): Promise<string> {
  const { operation, input, facts } = step;
  return sha256Hex(canonicalJson({ operation, input, facts }));
}

type StagedDecision = Readonly<{
  decisionId: string;
  digest: string;
  state: DecisionState;
  expiresAt: number;
}>;

/**
 * Freezes one step for a person. The id comes from the activity line, so a
 * call that runs again finds its first decision and asks nobody a second time.
 */
export async function stageOperationDecision(
  scope: OrganisationExecutionScope,
  /** The same step of the same chat, which waits already for this person. */
  same: DecisionIn<"waiting"> | null,
  step: Pick<
    OperationDecision,
    | "operation"
    | "input"
    | "facts"
    | "level"
    | "reason"
    | "askerPersonId"
    | "requestedByPersonId"
    | "flow"
    | "role"
    | "caseId"
    | "activityId"
  >,
  now: number,
): Promise<StagedDecision> {
  const [inputDigest, digest] = await Promise.all([
    operationDigest(step.operation, step.input),
    decisionDigest(step),
  ]);
  if (same !== null) {
    if (same.digest !== digest)
      await refreshDecisionFacts(scope, same, step.facts, digest);
    return { ...same, digest };
  }
  const decisionId = step.activityId.replace(/^act_/u, "dec_");
  const expiresAt =
    now + (step.askerPersonId === null ? ROLE_LIFETIME_MS : ASKER_LIFETIME_MS);
  const written = await scope.database
    .prepare(
      `INSERT INTO operation_decision (
         organisation_id, decision_id, operation, input_json, input_digest,
         facts_json, level, reason, asker_person_id, role, case_id, activity_id,
         state, created_at, expires_at, digest, requested_by_person_id, flow_json
       ) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'waiting', ?13, ?14,
                ?18, ?19, ?20
       WHERE EXISTS (SELECT 1 FROM organisation_placement
         WHERE organisation_id = ?1 AND placement_epoch = ?15
           AND placement_cell_id = ?16 AND fence_token = ?17
           AND status = 'active')
       ON CONFLICT (organisation_id, decision_id) DO NOTHING`,
    )
    .bind(
      scope.organisationId,
      decisionId,
      step.operation,
      JSON.stringify(step.input),
      inputDigest,
      JSON.stringify(step.facts),
      step.level,
      step.reason,
      step.askerPersonId,
      step.role,
      step.caseId,
      step.activityId,
      now,
      expiresAt,
      scope.placement.placementEpoch,
      scope.placement.placementCellId,
      scope.fenceToken,
      digest,
      step.requestedByPersonId,
      step.flow,
    )
    .run();
  if (written.meta.changes === 1)
    return { decisionId, digest, state: "waiting", expiresAt };
  const stored = await readOperationDecision(
    scope.database,
    scope.organisationId,
    decisionId,
    now,
  );
  if (stored === null) throw new Error("Operation decision was not stored");
  return stored;
}

/**
 * Puts the values of today on a card that waits. The answer to the earlier
 * values then fits no card, so nobody allows a change that they did not see.
 */
export async function refreshDecisionFacts(
  scope: OrganisationExecutionScope,
  decision: Pick<OperationDecision, "decisionId" | "digest">,
  facts: readonly OperationFact[],
  digest: string,
): Promise<void> {
  await scope.database
    .prepare(
      `UPDATE operation_decision SET facts_json = ?1, digest = ?2
        WHERE organisation_id = ?3 AND decision_id = ?4 AND digest = ?5
          AND state = 'waiting'`,
    )
    .bind(
      JSON.stringify(facts),
      digest,
      scope.organisationId,
      decision.decisionId,
      decision.digest,
    )
    .run();
}

/**
 * Gives a step to each person with the role, after the person who asked
 * allowed what the content of the chat asked. The step has a decide role that
 * this person does not have, so the allow does not run it. The row keeps that
 * allow in its flow context, and it waits a day from now. Null when the
 * decision does not wait for that person with these values now.
 */
export async function passDecisionOn(
  scope: OrganisationExecutionScope,
  decision: DecisionIn<"waiting">,
  now: number,
): Promise<PassedOnDecision | null> {
  const { requestedByPersonId, flow } = decision;
  if (
    decision.decider !== "asker" ||
    requestedByPersonId === null ||
    flow === null
  )
    return null;
  const expiresAt = now + ROLE_LIFETIME_MS;
  const passed = await scope.database
    .prepare(
      `UPDATE operation_decision
          SET asker_person_id = NULL, expires_at = ?1,
              flow_json = json_set(flow_json, '$.askerAllowed', 1)
        WHERE organisation_id = ?2 AND decision_id = ?3 AND digest = ?4
          AND asker_person_id = ?5 AND flow_json IS NOT NULL
          AND state = 'waiting' AND expires_at > ?6`,
    )
    .bind(
      expiresAt,
      scope.organisationId,
      decision.decisionId,
      decision.digest,
      decision.askerPersonId,
      now,
    )
    .run();
  return passed.meta.changes === 1
    ? {
        ...decision,
        decider: "role_after_asker",
        askerPersonId: null,
        requestedByPersonId,
        flow,
        expiresAt,
      }
    : null;
}

/** How long the gate looks for the outcome of a step that nobody knows. */
const RECOVERY_MS = ROLE_LIFETIME_MS;

export type OpenTwins = Readonly<{
  waiting: readonly DecisionIn<"waiting">[];
  lost: DecisionIn<"allowed" | "unknown"> | null;
}>;

export const NO_TWINS: OpenTwins = { waiting: [], lost: null };

/**
 * The same step from the same chat that has no end yet, oldest first. A step
 * that no chat asked for is the same step only for the person who asked.
 */
export async function openTwins(
  scope: OrganisationExecutionScope,
  step: Pick<
    OperationDecision,
    "operation" | "input" | "caseId" | "requestedByPersonId"
  >,
  now: number,
): Promise<OpenTwins> {
  const rows = await scope.database
    .prepare(
      `SELECT ${COLUMNS} FROM operation_decision
        WHERE organisation_id = ?1 AND input_digest = ?2 AND case_id IS ?3
          AND ((state = 'waiting' AND expires_at > ?4)
            OR (state IN ('allowed', 'unknown') AND decided_at > ?5
              AND (case_id IS NOT NULL OR requested_by_person_id IS ?6)))
        ORDER BY created_at LIMIT 10`,
    )
    .bind(
      scope.organisationId,
      await operationDigest(step.operation, step.input),
      step.caseId,
      now,
      now - RECOVERY_MS,
      step.requestedByPersonId,
    )
    .all<Record<string, unknown>>();
  const twins = (rows.results ?? []).map((row) => parseDecision(row, now));
  return {
    waiting: twins.filter((twin) => twin.state === "waiting"),
    lost:
      twins.find(
        (twin) => twin.state === "allowed" || twin.state === "unknown",
      ) ?? null,
  };
}

/**
 * Takes a step with an unknown outcome for one more run: the claim that the
 * new run holds. Null when another call took it first.
 */
export async function takeForRecovery(
  scope: OrganisationExecutionScope,
  decision: DecisionIn<"unknown">,
  now: number,
): Promise<DecisionIn<"allowed"> | null> {
  const taken = await scope.database
    .prepare(
      `UPDATE operation_decision SET state = 'allowed', decided_at = ?1
        WHERE organisation_id = ?2 AND decision_id = ?3 AND decided_at = ?4
          AND state IN ('allowed', 'unknown')`,
    )
    .bind(now, scope.organisationId, decision.decisionId, decision.decidedAt)
    .run();
  return taken.meta.changes === 1
    ? { ...decision, state: "allowed", decidedAt: now }
    : null;
}

const COLUMNS = `decision_id AS decisionId, operation, input_json AS inputJson,
  digest, facts_json AS factsJson, level, reason,
  asker_person_id AS askerPersonId, role, case_id AS caseId,
  requested_by_person_id AS requestedByPersonId, flow_json AS flowJson,
  json_extract(flow_json, '$.askerAllowed') AS askerAllowed,
  activity_id AS activityId, state, refusal_code AS refusalCode,
  created_at AS createdAt, expires_at AS expiresAt, decided_at AS decidedAt,
  decided_by_user_id AS decidedByUserId`;

export async function readOperationDecision(
  db: OrganisationDatabase,
  organisationId: string,
  decisionId: string,
  now: number,
): Promise<OperationDecision | null> {
  const row = await db
    .prepare(
      `SELECT ${COLUMNS} FROM operation_decision
        WHERE organisation_id = ? AND decision_id = ?`,
    )
    .bind(organisationId, decisionId)
    .first<Record<string, unknown>>();
  return row === null ? null : parseDecision(row, now);
}

/** The decisions of one chat, or the ones that wait in the Organisation. */
export async function listOperationDecisions(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: string;
    /** Each state of this Case. Null: only what waits, in each Case. */
    caseId: string | null;
    now: number;
    limit: number;
  }>,
): Promise<readonly OperationDecision[]> {
  const rows = await input.db
    .prepare(
      `SELECT ${COLUMNS} FROM operation_decision
        WHERE organisation_id = ?1
          AND CASE WHEN ?2 IS NULL
            THEN state = 'waiting' AND expires_at > ?3 ELSE case_id = ?2 END
        ORDER BY created_at DESC, decision_id DESC LIMIT ?4`,
    )
    .bind(input.organisationId, input.caseId, input.now, input.limit)
    .all<Record<string, unknown>>();
  return (rows.results ?? []).map((row) => parseDecision(row, input.now));
}

type DecisionAnswer = Readonly<{
  userId: string;
  /** `card`: a press. `phrase`: a spoken phrase after a read-back. */
  factor: "card" | "phrase";
  now: number;
}>;

/**
 * Records the answer of a person, one time. The digest of the decision is what
 * the person saw: an answer to another input changes nothing. Null when the
 * decision does not wait now.
 */
export async function answerOperationDecision<
  Answer extends "allowed" | "denied",
>(
  scope: OrganisationExecutionScope,
  decision: DecisionIn<"waiting">,
  state: Answer,
  { userId, factor, now }: DecisionAnswer,
): Promise<(DecisionStep & DecidedBy & Readonly<{ state: Answer }>) | null> {
  const written = await scope.database
    .prepare(
      `UPDATE operation_decision
          SET state = ?1, decided_by_user_id = ?2, decided_factor = ?3,
              decided_at = ?4
        WHERE organisation_id = ?5 AND decision_id = ?6 AND digest = ?7
          AND state = 'waiting' AND expires_at > ?4`,
    )
    .bind(
      state,
      userId,
      factor,
      now,
      scope.organisationId,
      decision.decisionId,
      decision.digest,
    )
    .run();
  return written.meta.changes === 1
    ? { ...decision, state, decidedAt: now, decidedByUserId: userId }
    : null;
}

export type DecisionEnd =
  | Readonly<{ state: "done" | "unknown" }>
  | Readonly<{ state: "refused"; refusalCode: string }>;

export async function finishOperationDecision(
  scope: OrganisationExecutionScope,
  claim: DecisionIn<"allowed">,
  end: DecisionEnd,
): Promise<void> {
  await scope.database
    .prepare(
      `UPDATE operation_decision SET state = ?1, refusal_code = ?2
        WHERE organisation_id = ?3 AND decision_id = ?4
          AND ((state = 'allowed' AND decided_at = ?5)
            OR (?1 = 'done' AND state IN ('allowed', 'refused', 'unknown')))`,
    )
    .bind(
      end.state,
      end.state === "refused" ? end.refusalCode : null,
      scope.organisationId,
      claim.decisionId,
      claim.decidedAt,
    )
    .run();
}

/** The statement that deletes the decisions of one Case, for the erase of a chat. */
export function deleteCaseDecisionsStatement(
  db: OrganisationDatabase,
  organisationId: string,
  caseId: string,
): D1PreparedStatement {
  return db
    .prepare(
      "DELETE FROM operation_decision WHERE organisation_id = ? AND case_id = ?",
    )
    .bind(organisationId, caseId);
}

/**
 * Deletes the decisions that are as old as an activity line that goes: a
 * frozen input has no use without its line. The daily pass calls it. With no
 * decision, it reads nothing and writes nothing.
 */
export async function deleteOldDecisions(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: string;
    now: number;
  }>,
): Promise<void> {
  await input.db
    .prepare(
      "DELETE FROM operation_decision WHERE organisation_id = ? AND created_at < ?",
    )
    .bind(input.organisationId, input.now - ACTIVITY_RETENTION_MS)
    .run();
}

/** An allowed step that has no end after this time lost its process. */
const RUN_LIMIT_MS = 60_000;

/**
 * A row as it reads now. Nobody writes an expiry, so an idle Organisation
 * writes nothing: the time in the row says it.
 */
function parseDecision(
  row: Record<string, unknown>,
  now: number,
): OperationDecision {
  const step = parseStep(row);
  const state = OPERATION_DECISION_STATES.find((entry) => entry === row.state);
  switch (state) {
    case "waiting":
    case "expired":
      return {
        ...step,
        state: step.expiresAt <= now ? "expired" : state,
      };
    case "allowed": {
      const decided = parseDecidedBy(row);
      return {
        ...step,
        ...decided,
        state: decided.decidedAt + RUN_LIMIT_MS <= now ? "unknown" : state,
      };
    }
    case "done":
    case "unknown":
    case "denied":
      return { ...step, ...parseDecidedBy(row), state };
    case "refused":
      if (typeof row.refusalCode !== "string") throw invalidRow();
      return {
        ...step,
        ...parseDecidedBy(row),
        state,
        refusalCode: row.refusalCode,
      };
    case undefined:
      throw invalidRow();
    default:
      return assertNever(state);
  }
}

function parseStep(row: Record<string, unknown>): DecisionStep {
  const facts: unknown = JSON.parse(String(row.factsJson));
  if (
    !Array.isArray(facts) ||
    !facts.every(isRecord) ||
    typeof row.createdAt !== "number" ||
    typeof row.expiresAt !== "number"
  )
    throw invalidRow();
  const step = {
    decisionId: String(row.decisionId),
    operation: String(row.operation),
    input: JSON.parse(String(row.inputJson)),
    digest: String(row.digest),
    facts: facts as unknown as readonly OperationFact[],
    level: row.level as DecisionLevel,
    reason: row.reason as DecisionReason,
    requestedByPersonId:
      typeof row.requestedByPersonId === "string"
        ? row.requestedByPersonId
        : null,
    flow: typeof row.flowJson === "string" ? row.flowJson : null,
    role: row.role as ControlRole,
    caseId: typeof row.caseId === "string" ? row.caseId : null,
    activityId: String(row.activityId),
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
  };
  const { askerPersonId } = row;
  if (row.askerAllowed === 1) {
    const { requestedByPersonId, flow } = step;
    if (askerPersonId !== null || requestedByPersonId === null || flow === null)
      throw invalidRow();
    return {
      ...step,
      decider: "role_after_asker",
      askerPersonId,
      requestedByPersonId,
      flow,
    };
  }
  return typeof askerPersonId === "string"
    ? { ...step, decider: "asker", askerPersonId }
    : { ...step, decider: "role", askerPersonId: null };
}

function parseDecidedBy({
  decidedAt,
  decidedByUserId,
}: Record<string, unknown>): DecidedBy {
  if (typeof decidedAt !== "number" || typeof decidedByUserId !== "string")
    throw invalidRow();
  return { decidedAt, decidedByUserId };
}

function invalidRow(): Error {
  return new Error("Operation decision row is invalid");
}
