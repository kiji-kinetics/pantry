import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { isRecord } from "@kiji-kinetics/std";
import { readLastControlMutation } from "@kiji-kinetics/tenancy/data/control-mutation";
import { roleReaches } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { personReaderKey, settleActivity } from "./activity";
import { operationDecider, tellUndone } from "./answer";
import {
  answerOperationDecision,
  isUndoKey,
  readOperationDecision,
  readUndoDecisions,
  undoKeyOf,
  type DecisionIn,
} from "./decisions";
import {
  hasOperationGrant,
  OPERATION_RECEIPTS,
  readDecisionOutcome,
  runOperation,
  type GateAnswer,
} from "./gate";
import { decidingMember } from "./shared-screen";
import {
  decideRoleOf,
  levelOf,
  undoStepOf,
  type Operation,
  type OperationMember,
  type PersonActor,
  type UndoStep,
} from "./operation";

const UNDO_MS = 10 * 60 * 1_000;

type MadeStep = Readonly<{
  operation: Operation<Env>;
  input: unknown;
  outcome: unknown;
}>;

type FoundUndo = Omit<MadeStep, "outcome">;

export function findUndo(
  scope: OrganisationExecutionScope,
  member: OperationMember,
  made: MadeStep,
): Promise<FoundUndo | null> {
  return openUndo(
    scope,
    member,
    made.operation,
    undoStepOf(made.operation, made.input, made.outcome),
  );
}

async function openUndo(
  scope: OrganisationExecutionScope,
  member: OperationMember,
  made: Operation<Env>,
  undo: UndoStep | null,
): Promise<FoundUndo | null> {
  if (undo === null) return null;
  const operation = operationDecider.use().registry.find(undo.id);
  if (operation === null) return null;
  const { level } = levelOf(operation);
  return level < 4 &&
    level <= levelOf(made).level &&
    roleReaches(member.role, decideRoleOf(operation)) &&
    operation.admit(undo.input).kind === "admitted" &&
    (await hasOperationGrant(operation, scope, member))
    ? { operation, input: undo.input }
    : null;
}

type UndoCall = Readonly<{
  scope: OrganisationExecutionScope;
  organisationId: OrganisationId;
  member: OperationMember;
  now: number;
}>;

async function takeBack(
  env: Env,
  { scope, member, now }: UndoCall,
  { operation, input }: FoundUndo,
  taken: Readonly<{
    changeKey: string;
    attemptKey: string;
    through: PersonActor["through"];
  }>,
): Promise<GateAnswer | null> {
  const { changeKey, attemptKey, through } = taken;
  const earlier = await readUndoDecisions(
    scope.database,
    scope.organisationId,
    changeKey,
    now,
  );
  if (earlier.some(({ state }) => state === "done")) return null;
  if (through === "page")
    for (const undo of earlier)
      if (
        undo.state === "allowed" ||
        undo.state === "unknown" ||
        (undo.state === "waiting" &&
          !(await closeUndo(scope, member, undo, now)))
      )
        return { kind: "unknown", activityId: undo.activityId };
  const answer = await runOperation({
    operation,
    value: input,
    actor: { kind: "person", member, through },
    context: { env, scope, now, guard: (call) => call, key: attemptKey },
    readerKey: personReaderKey(member.personId),
    turn: null,
    flow: null,
    undoes: changeKey,
  });
  if (answer.kind === "done") await tellUndone(env, scope, changeKey, now);
  return answer;
}

async function closeUndo(
  scope: OrganisationExecutionScope,
  member: OperationMember,
  undo: DecisionIn<"waiting">,
  now: number,
): Promise<boolean> {
  const closed = await answerOperationDecision(scope, undo, "denied", {
    userId: member.userId,
    screenId: member.screen?.screenId ?? null,
    proof: { kind: "card" },
    now,
  });
  if (closed !== null)
    await settleActivity(
      scope,
      undo.activityId,
      { status: "failed", reference: null },
      now,
    );
  return closed !== null;
}

export async function undoAllowedOperation(
  env: Env,
  given: UndoCall & Readonly<{ decisionId: string }>,
): Promise<Readonly<{
  operation: Operation<Env>;
  answer: GateAnswer;
}> | null> {
  const { scope, decisionId, now } = given;
  const { screen, userId } = given.member;
  const decision = await readOperationDecision(
    scope.database,
    given.organisationId,
    decisionId,
    now,
  );
  if (
    decision?.state !== "done" ||
    decision.decidedByUserId !== userId ||
    (screen !== undefined && decision.decidedScreenId !== screen.screenId) ||
    now - decision.decidedAt > UNDO_MS
  )
    return null;
  const allowed = operationDecider.use().registry.find(decision.operation);
  const member =
    allowed === null ? null : decidingMember(allowed, decision, given.member);
  if (allowed === null || member === null) return null;
  const receipt = await readDecisionOutcome(allowed, decision, member, {
    env,
    scope,
    now,
    guard: (call) => call,
  });
  if (receipt === null) return null;
  const undo = await findUndo(scope, member, {
    operation: allowed,
    input: decision.input,
    outcome: receipt.outcome,
  });
  if (undo === null) return null;
  const answer = await takeBack(env, { ...given, member }, undo, {
    changeKey: decisionId,
    attemptKey: undoKeyOf(decisionId),
    through: "page",
  });
  return answer === null ? null : { operation: undo.operation, answer };
}

type LastStep =
  | Readonly<{ kind: "none" | "undone" | "final" }>
  | Readonly<{
      kind: "undo";
      answer: GateAnswer;
      operation: Operation<Env>;
    }>;

export async function undoLastStep(
  env: Env,
  given: UndoCall & Readonly<{ key: string }>,
): Promise<LastStep> {
  const { scope, organisationId, member, now } = given;
  const last = await readLastControlMutation(scope.database, {
    userId: member.userId,
    organisationScope: organisationId,
    since: now - UNDO_MS,
    operationRoute: OPERATION_RECEIPTS,
    screenId: member.screen?.screenId ?? null,
  });
  if (last === null) return { kind: "none" };
  const { idempotencyKey: changeKey, responseBody } = last;
  if (isUndoKey(changeKey)) return { kind: "undone" };
  const made =
    last.route === OPERATION_RECEIPTS
      ? operationDecider.use().registry.find(last.operation)
      : null;
  if (made === null || !isRecord(responseBody)) return { kind: "final" };
  const undo = await openUndo(
    scope,
    member,
    made,
    (responseBody.undo ?? null) as UndoStep | null,
  );
  if (undo === null) return { kind: "final" };
  const answer = await takeBack(env, given, undo, {
    changeKey,
    attemptKey: undoKeyOf(given.key),
    through: "voice",
  });
  return answer === null
    ? { kind: "undone" }
    : { kind: "undo", operation: undo.operation, answer };
}
