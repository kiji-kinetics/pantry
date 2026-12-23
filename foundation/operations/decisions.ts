import type { ControlRole } from "@kiji-kinetics/tenancy/data/control-plane";
import { canonicalJson, isRecord, sha256Hex } from "@kiji-kinetics/std";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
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
 * waiting -> allowed -> done | refused | unknown ; waiting -> denied | expired.
 * `allowed` is the short time in which the server runs the step. A process
 * that is lost there leaves it, and a read shows it as `unknown`.
 */
export type DecisionState =
  "waiting" | "allowed" | "done" | "refused" | "unknown" | "denied" | "expired";

const DECISION_STATES: readonly DecisionState[] = [
  "waiting",
  "allowed",
  "done",
  "refused",
  "unknown",
  "denied",
  "expired",
];

/** What each state means, in words for an agent. */
export const DECISION_MEANING: Readonly<Record<DecisionState, string>> = {
  waiting: "Waits for a person. Nothing changed yet.",
  allowed: "A person allowed it. Pantry runs the step now.",
  done: "A person allowed it, and the change happened.",
  refused:
    "A person allowed it, but Pantry refused the change. The code says why. Nothing changed.",
  unknown:
    "A person allowed it, but Pantry does not know if the change happened. Read the record before a new step.",
  denied: "A person refused it. Nothing changed.",
  expired: "Nobody decided in time. Nothing changed.",
};

export type OperationDecision = Readonly<{
  decisionId: string;
  operation: string;
  input: unknown;
  /** The digest of the operation and its input: the exact thing allowed. */
  digest: string;
  facts: readonly OperationFact[];
  level: DecisionLevel;
  reason: DecisionReason;
  /** Only this person decides. Null: each person with the role. */
  askerPersonId: string | null;
  role: ControlRole;
  caseId: string | null;
  activityId: string;
  state: DecisionState;
  /** The code of a refusal after an allow. */
  refusalCode: string | null;
  createdAt: number;
  expiresAt: number;
  decidedAt: number | null;
  decidedByUserId: string | null;
}>;

/** The person who asked is there now; another person needs a day. */
const ASKER_LIFETIME_MS = 60 * 60 * 1_000;
const ROLE_LIFETIME_MS = 24 * 60 * 60 * 1_000;

export function operationDigest(
  operation: string,
  input: unknown,
): Promise<string> {
  return sha256Hex(canonicalJson({ operation, input }));
}

export type StagedDecision = Readonly<{
  decisionId: string;
  state: DecisionState;
  expiresAt: number;
}>;

/**
 * Freezes one step for a person. The id comes from the activity line, so a
 * call that runs again finds its first decision and asks nobody a second time.
 */
export async function stageOperationDecision(
  scope: OrganisationExecutionScope,
  step: Pick<
    OperationDecision,
    | "operation"
    | "input"
    | "facts"
    | "level"
    | "reason"
    | "askerPersonId"
    | "role"
    | "caseId"
    | "activityId"
  >,
  now: number,
): Promise<StagedDecision> {
  const digest = await operationDigest(step.operation, step.input);
  const same = await waitingTwin(scope, step, digest, now);
  if (same !== null) return same;
  const decisionId = step.activityId.replace(/^act_/u, "dec_");
  const expiresAt =
    now + (step.askerPersonId === null ? ROLE_LIFETIME_MS : ASKER_LIFETIME_MS);
  const written = await scope.database
    .prepare(
      `INSERT INTO operation_decision (
         organisation_id, decision_id, operation, input_json, input_digest,
         facts_json, level, reason, asker_person_id, role, case_id, activity_id,
         state, created_at, expires_at
       ) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'waiting', ?13, ?14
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
      digest,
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
    )
    .run();
  if (written.meta.changes === 1)
    return { decisionId, state: "waiting", expiresAt };
  const stored = await readOperationDecision(
    scope.database,
    scope.organisationId,
    decisionId,
    now,
  );
  if (stored === null) throw new Error("Operation decision was not stored");
  return { decisionId, state: stored.state, expiresAt: stored.expiresAt };
}

/**
 * The same step that waits already for the same person, from the same chat.
 * An agent that asks again gets that one, so nobody sees two equal cards.
 */
async function waitingTwin(
  scope: OrganisationExecutionScope,
  step: Pick<OperationDecision, "askerPersonId" | "caseId">,
  digest: string,
  now: number,
): Promise<StagedDecision | null> {
  const row = await scope.database
    .prepare(
      `SELECT decision_id AS decisionId, expires_at AS expiresAt
         FROM operation_decision
        WHERE organisation_id = ?1 AND state = 'waiting' AND expires_at > ?2
          AND input_digest = ?3 AND case_id IS ?4 AND asker_person_id IS ?5
        ORDER BY created_at LIMIT 1`,
    )
    .bind(scope.organisationId, now, digest, step.caseId, step.askerPersonId)
    .first<{ decisionId: string; expiresAt: number }>();
  return row === null ? null : { ...row, state: "waiting" };
}

const COLUMNS = `decision_id AS decisionId, operation, input_json AS inputJson,
  input_digest AS digest, facts_json AS factsJson, level, reason,
  asker_person_id AS askerPersonId, role, case_id AS caseId,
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

/**
 * Records the answer of a person, one time. `digest` is what the person saw:
 * an answer to another input changes nothing. Null when the decision does not
 * wait now.
 */
export async function answerOperationDecision(
  scope: OrganisationExecutionScope,
  answer: Readonly<{
    decisionId: string;
    digest: string;
    allow: boolean;
    userId: string;
    /** `card`: a press. `phrase`: a spoken phrase after a read-back. */
    factor: "card" | "phrase";
    now: number;
  }>,
): Promise<OperationDecision | null> {
  const written = await scope.database
    .prepare(
      `UPDATE operation_decision
          SET state = ?1, decided_by_user_id = ?2, decided_factor = ?3,
              decided_at = ?4
        WHERE organisation_id = ?5 AND decision_id = ?6 AND input_digest = ?7
          AND state = 'waiting' AND expires_at > ?4`,
    )
    .bind(
      answer.allow ? "allowed" : "denied",
      answer.userId,
      answer.factor,
      answer.now,
      scope.organisationId,
      answer.decisionId,
      answer.digest,
    )
    .run();
  if (written.meta.changes !== 1) return null;
  return readOperationDecision(
    scope.database,
    scope.organisationId,
    answer.decisionId,
    answer.now,
  );
}

/** Records how the allowed step ended. */
export async function finishOperationDecision(
  scope: OrganisationExecutionScope,
  decisionId: string,
  end: Readonly<{
    state: "done" | "refused" | "unknown";
    refusalCode: string | null;
  }>,
): Promise<void> {
  await scope.database
    .prepare(
      `UPDATE operation_decision SET state = ?1, refusal_code = ?2
        WHERE organisation_id = ?3 AND decision_id = ?4 AND state = 'allowed'`,
    )
    .bind(end.state, end.refusalCode, scope.organisationId, decisionId)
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
  const state = DECISION_STATES.find((entry) => entry === row.state);
  const facts: unknown = JSON.parse(String(row.factsJson));
  if (
    state === undefined ||
    !Array.isArray(facts) ||
    !facts.every(isRecord) ||
    typeof row.createdAt !== "number" ||
    typeof row.expiresAt !== "number"
  )
    throw new Error("Operation decision row is invalid");
  const decidedAt = typeof row.decidedAt === "number" ? row.decidedAt : null;
  return {
    decisionId: String(row.decisionId),
    operation: String(row.operation),
    input: JSON.parse(String(row.inputJson)),
    digest: String(row.digest),
    facts: facts as unknown as readonly OperationFact[],
    level: row.level as DecisionLevel,
    reason: row.reason as DecisionReason,
    askerPersonId:
      typeof row.askerPersonId === "string" ? row.askerPersonId : null,
    role: row.role as ControlRole,
    caseId: typeof row.caseId === "string" ? row.caseId : null,
    activityId: String(row.activityId),
    state:
      state === "waiting" && row.expiresAt <= now
        ? "expired"
        : state === "allowed" && (decidedAt ?? 0) + RUN_LIMIT_MS <= now
          ? "unknown"
          : state,
    refusalCode: typeof row.refusalCode === "string" ? row.refusalCode : null,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    decidedAt,
    decidedByUserId:
      typeof row.decidedByUserId === "string" ? row.decidedByUserId : null,
  };
}
