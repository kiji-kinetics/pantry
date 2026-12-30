import { HIGHEST_SPOKEN_LEVEL } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { definePort } from "@kiji-kinetics/kernel/port";
import { assertNever, errorMessage } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { settleActivity } from "./activity";
import {
  answerOperationDecision,
  readOperationDecision,
  type OperationDecision,
} from "./decisions";
import { wakeWatches } from "./event-watch";
import {
  allowOperation,
  roleReaches,
  type AllowAnswer,
  type FlowAnswer,
} from "./gate";
import type { Operation, OperationMember } from "./operation";
import type { OperationRegistry } from "./registry";

/**
 * The answer of a person to an operation that waits (FND-06, FND-12). A press
 * on a card in the Portal, a press on a card in Slack and a spoken phrase all
 * end here, so each one has the same checks and the same end.
 */

/** How an operation that waited ended. */
export type OperationEnd = "done" | "refused" | "unknown" | "denied";

/** What an answer needs of the Worker. */
export type OperationDecider<Bindings> = Readonly<{
  registry: OperationRegistry<Bindings>;
  /** The exit check of a turn again, from the context that a decision keeps. */
  flow: (
    scope: OrganisationExecutionScope,
    operation: Operation<Bindings>,
    stored: string,
    /** The frozen input: a send names its account from it. */
    input: unknown,
  ) => Promise<FlowAnswer>;
  /** Whether this person spoke the phrase of this exact card just now. */
  phraseHeard: (
    scope: OrganisationExecutionScope,
    heard: Readonly<{ userId: string; card: OperationCardId; now: number }>,
  ) => Promise<boolean>;
  /**
   * Tells the place that asked: the agent learns the end of its step, and a
   * card in a thread shows the state of now.
   */
  tell: (
    env: Bindings,
    scope: OrganisationExecutionScope,
    told: Readonly<{
      operation: Operation<Bindings>;
      decision: OperationDecision;
      /** `values_changed`: the card waits still, with what it shows now. */
      end: OperationEnd | "values_changed";
    }>,
  ) => Promise<void>;
}>;

export const operationDecider =
  definePort<OperationDecider<Env>>("operation_decider");

/** One card with its values: another value makes another card. */
export type OperationCardId = Readonly<{ decisionId: string; digest: string }>;

type AnsweredOperation =
  /** To a person who may not decide it, the question does not exist. */
  | Readonly<{ kind: "not_found" }>
  | Readonly<{ kind: "role"; operation: Operation<Env> }>
  /** The step needs a press on its card, or the phrase is not of this card. */
  | Readonly<{ kind: "phrase_refused" }>
  | Readonly<{ kind: "denied"; operation: Operation<Env> }>
  | Readonly<{
      kind: "answered";
      operation: Operation<Env>;
      answer: AllowAnswer;
    }>;

/** Whether the question is for this member (FND-06). */
export function mayDecide(
  decision: Pick<OperationDecision, "askerPersonId" | "role">,
  member: Pick<OperationMember, "personId" | "role">,
): boolean {
  return decision.askerPersonId === null
    ? roleReaches(member.role, decision.role)
    : decision.askerPersonId === member.personId;
}

/** The person who may answer, and the person for whom the step was asked. */
export function mayKnowDecision(
  decision: Pick<
    OperationDecision,
    "askerPersonId" | "role" | "requestedByPersonId"
  >,
  member: Pick<OperationMember, "personId" | "role">,
): boolean {
  return (
    mayDecide(decision, member) ||
    decision.requestedByPersonId === member.personId
  );
}

export async function answerOperation(
  env: Env,
  given: Readonly<{
    scope: OrganisationExecutionScope;
    organisationId: OrganisationId;
    member: OperationMember;
    card: OperationCardId;
    answer: "allow" | "refuse";
    factor: "card" | "phrase";
    now: number;
  }>,
): Promise<AnsweredOperation> {
  const { registry, flow, phraseHeard } = operationDecider.use();
  const { scope, member, card, factor, now } = given;
  const decision = await readOperationDecision(
    scope.database,
    given.organisationId,
    card.decisionId,
    now,
  );
  if (decision === null || !mayDecide(decision, member))
    return { kind: "not_found" };
  const operation = registry.find(decision.operation);
  if (operation === null) return { kind: "not_found" };
  if (!roleReaches(member.role, operation.authority.role))
    return { kind: "role", operation };
  if (
    factor === "phrase" &&
    (decision.level > HIGHEST_SPOKEN_LEVEL ||
      !(await phraseHeard(scope, { userId: member.userId, card, now })))
  )
    return { kind: "phrase_refused" };
  if (given.answer === "refuse") {
    // A refusal holds for the step, whatever its values are now.
    const refused = await answerOperationDecision(scope, {
      decisionId: decision.decisionId,
      digest: decision.digest,
      allow: false,
      userId: member.userId,
      factor,
      now,
    });
    if (refused === null)
      return { kind: "answered", operation, answer: { kind: "not_waiting" } };
    await settleActivity(
      scope,
      decision.activityId,
      { status: "failed", reference: null },
      now,
    );
    await tell(env, scope, operation, decision, "denied");
    return { kind: "denied", operation };
  }
  const answer = await allowOperation(operation, decision, {
    context: {
      env,
      scope,
      actor: { kind: "person", member, through: "page" },
      now,
      guard: (outbound) => outbound,
    },
    digest: card.digest,
    factor,
    flow: (stored) => flow(scope, operation, stored, decision.input),
  });
  const end = endOf(answer);
  if (end !== null)
    await tell(
      env,
      scope,
      operation,
      answer.kind === "values_changed" || answer.kind === "passed_on"
        ? answer.decision
        : decision,
      end,
    );
  return { kind: "answered", operation, answer };
}

/** Null when this answer changed nothing about the question. */
function endOf(answer: AllowAnswer): OperationEnd | "values_changed" | null {
  switch (answer.kind) {
    case "done":
    case "unknown":
    case "values_changed":
      return answer.kind;
    // The card waits still, and it names the people who decide now.
    case "passed_on":
      return "values_changed";
    case "refused":
    case "stopped":
      return "refused";
    // The step waits still, or another answer came first.
    case "not_waiting":
    case "not_checked":
      return null;
    case "unavailable":
    case "invalid":
    case "forbidden":
    case "conflict":
    case "staged":
      return "refused";
    default:
      return assertNever(answer);
  }
}

/**
 * Tells the place that asked, and each chat that watches for the answer. The
 * change is certain now, so a message that fails must not say otherwise.
 */
async function tell(
  env: Env,
  scope: OrganisationExecutionScope,
  operation: Operation<Env>,
  decision: OperationDecision,
  end: OperationEnd | "values_changed",
): Promise<void> {
  try {
    await operationDecider.use().tell(env, scope, { operation, decision, end });
  } catch (error) {
    traceWarn("operation.end_not_told", {
      requestId: newRequestId(),
      operation: operation.id,
      end,
      error: errorMessage(error).slice(0, 500),
    });
  }
  // A step that waits again with new values has no answer yet.
  if (end === "values_changed") return;
  const { decisionId } = decision;
  await wakeWatches(env, scope, [
    {
      kind: "decision.answered",
      eventId: `answered:${decisionId}`,
      subjectId: decisionId,
      at: Date.now(),
      mayKnow: (member) => mayKnowDecision(decision, member),
      toldCaseId: decision.caseId,
    },
  ]);
}
