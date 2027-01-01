import type { StrongSignIn } from "@kiji-kinetics/authority/approval-authentication";
import { takesSpokenYes, type VoiceHearers } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { definePort } from "@kiji-kinetics/kernel/port";
import { assertNever, errorMessage } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import { roleReaches } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { settleActivity } from "./activity";
import {
  answerOperationDecision,
  readOperationDecision,
  type DecisionProof,
  type OperationDecision,
} from "./decisions";
import { wakeWatches } from "./event-watch";
import {
  allowOperation,
  hasOperationGrant,
  readDecisionOutcome,
  type AllowAnswer,
  type FlowAnswer,
} from "./gate";
import type { Operation, OperationMember } from "./operation";
import type { OperationRegistry } from "./registry";
import { decidingMember, spokenYesOf } from "./shared-screen";

export type OperationEnd = "done" | "refused" | "unknown" | "denied";

export type OperationNews = OperationEnd | "undone";

export type OperationDecider<Bindings> = Readonly<{
  registry: OperationRegistry<Bindings>;
  flow: (
    scope: OrganisationExecutionScope,
    operation: Operation<Bindings>,
    stored: string,
    input: unknown,
  ) => Promise<FlowAnswer>;
  phraseHeard: (
    scope: OrganisationExecutionScope,
    heard: Readonly<{ userId: string; card: OperationCardId; now: number }>,
  ) => Promise<boolean>;
  tell: (
    env: Bindings,
    scope: OrganisationExecutionScope,
    told: Readonly<{
      operation: Operation<Bindings>;
      decision: OperationDecision;
      end: OperationNews | "values_changed";
    }>,
  ) => Promise<void>;
}>;

export const operationDecider =
  definePort<OperationDecider<Env>>("operation_decider");

export type OperationCardId = Readonly<{ decisionId: string; digest: string }>;

type DecisionFactor =
  | Readonly<{ kind: "card" }>
  | Readonly<{ kind: "phrase"; hearers: VoiceHearers }>;

type AnsweredOperation =
  | Readonly<{ kind: "not_found" }>
  | Readonly<{ kind: "role"; operation: Operation<Env> }>
  | Readonly<{ kind: "grant_required" }>
  | Readonly<{ kind: "phrase_refused" }>
  | Readonly<{ kind: "sign_in_required" }>
  | Readonly<{ kind: "denied"; operation: Operation<Env> }>
  | Readonly<{
      kind: "answered";
      operation: Operation<Env>;
      member: OperationMember;
      answer: AllowAnswer;
    }>;

export function mayDecide(
  decision: Pick<OperationDecision, "askerPersonId" | "role">,
  member: Pick<OperationMember, "personId" | "role">,
): boolean {
  return decision.askerPersonId === null
    ? roleReaches(member.role, decision.role)
    : decision.askerPersonId === member.personId;
}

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
    factor: DecisionFactor;
    signIn: ((card: OperationCardId) => Promise<StrongSignIn | null>) | null;
    now: number;
  }>,
): Promise<AnsweredOperation> {
  const { registry, flow, phraseHeard } = operationDecider.use();
  const { scope, card, factor, now } = given;
  const decision = await readOperationDecision(
    scope.database,
    given.organisationId,
    card.decisionId,
    now,
  );
  const operation =
    decision === null ? null : registry.find(decision.operation);
  if (decision === null || operation === null) return { kind: "not_found" };
  const member = decidingMember(operation, decision, given.member);
  if (member === null || !mayDecide(decision, member))
    return { kind: "not_found" };
  if (!roleReaches(member.role, operation.authority.role))
    return { kind: "role", operation };
  if (
    given.answer === "allow" &&
    !(await hasOperationGrant(operation, scope, member))
  )
    return { kind: "grant_required" };
  if (
    given.answer === "allow" &&
    factor.kind === "phrase" &&
    (!takesSpokenYes(spokenYesOf(operation, decision.level), factor.hearers) ||
      !(await phraseHeard(scope, { userId: member.userId, card, now })))
  )
    return { kind: "phrase_refused" };
  if (given.answer === "refuse") {
    const refused =
      decision.state === "waiting"
        ? await answerOperationDecision(scope, decision, "denied", {
            userId: member.userId,
            screenId: member.screen?.screenId ?? null,
            proof: { kind: factor.kind },
            now,
          })
        : null;
    if (refused === null)
      return {
        kind: "answered",
        operation,
        member,
        answer: { kind: "not_waiting" },
      };
    await settleActivity(
      scope,
      decision.activityId,
      { status: "failed", reference: null },
      now,
    );
    await tellDecisionEnd(env, scope, operation, decision, "denied");
    return { kind: "denied", operation };
  }
  const proof = await proofOf(decision, given);
  if (proof === null) return { kind: "sign_in_required" };
  const answer = await allowOperation(operation, decision, {
    context: {
      env,
      scope,
      actor: { kind: "person", member, through: "page" },
      now,
      guard: (outbound) => outbound,
    },
    digest: card.digest,
    proof,
    flow: (stored) => flow(scope, operation, stored, decision.input),
  });
  if (answer.kind === "done" && decision.undoes !== null)
    await tellUndone(env, scope, decision.undoes, now);
  const end = endOf(answer);
  if (end !== null)
    await tellDecisionEnd(
      env,
      scope,
      operation,
      answer.kind === "values_changed" || answer.kind === "passed_on"
        ? answer.decision
        : decision,
      end,
    );
  return { kind: "answered", operation, member, answer };
}

export async function answerAlreadyGiven(
  env: Env,
  given: Pick<
    Parameters<typeof answerOperation>[1],
    "scope" | "member" | "card" | "now"
  >,
): Promise<Variant<
  AllowAnswer,
  "done" | "refused" | "unavailable" | "unknown"
> | null> {
  const { scope, card, now } = given;
  const decision = await readOperationDecision(
    scope.database,
    scope.organisationId,
    card.decisionId,
    now,
  );
  const operation =
    decision === null
      ? null
      : operationDecider.use().registry.find(decision.operation);
  const member =
    decision === null || operation === null
      ? null
      : decidingMember(operation, decision, given.member);
  if (
    decision === null ||
    operation === null ||
    member === null ||
    decision.digest !== card.digest ||
    decision.state === "waiting" ||
    decision.state === "expired" ||
    decision.decidedByUserId !== member.userId
  )
    return null;
  switch (decision.state) {
    case "done":
      return readDecisionOutcome(operation, decision, member, {
        env,
        scope,
        now,
        guard: (outbound) => outbound,
      });
    case "refused":
      return decision.refusalCode in operation.refusals
        ? { kind: "refused", code: decision.refusalCode }
        : { kind: "unavailable" };
    case "allowed":
    case "unknown":
      return { kind: "unknown", activityId: decision.activityId };
    case "denied":
      return null;
    default:
      return assertNever(decision);
  }
}

async function proofOf(
  decision: OperationDecision,
  { card, factor, signIn }: Parameters<typeof answerOperation>[1],
): Promise<DecisionProof | null> {
  const allows =
    decision.state === "waiting" && decision.digest === card.digest;
  if (decision.level < 4 || !allows) return { kind: factor.kind };
  const proved = signIn === null ? null : await signIn(card);
  return proved === null ? null : { kind: "strong_sign_in", signIn: proved };
}

function endOf(answer: AllowAnswer): OperationEnd | "values_changed" | null {
  switch (answer.kind) {
    case "done":
    case "unknown":
    case "values_changed":
      return answer.kind;
    case "passed_on":
      return "values_changed";
    case "refused":
    case "stopped":
    case "unavailable":
      return "refused";
    case "not_waiting":
    case "not_checked":
      return null;
    default:
      return assertNever(answer);
  }
}

export async function tellUndone(
  env: Env,
  scope: OrganisationExecutionScope,
  decisionId: string,
  now: number,
): Promise<void> {
  const decision = await readOperationDecision(
    scope.database,
    scope.organisationId,
    decisionId,
    now,
  );
  const operation =
    decision === null
      ? null
      : operationDecider.use().registry.find(decision.operation);
  if (decision !== null && operation !== null)
    await tellDecisionEnd(env, scope, operation, decision, "undone");
}

async function tellDecisionEnd(
  env: Env,
  scope: OrganisationExecutionScope,
  operation: Operation<Env>,
  decision: OperationDecision,
  end: OperationNews | "values_changed",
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
  if (end === "values_changed" || end === "undone") return;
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
