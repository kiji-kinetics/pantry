import {
  hashPortalSubject,
  newControlMutationIdentity,
  prepareControlMutationReceipt,
  readControlMutationReplay,
} from "@kiji-kinetics/tenancy/data/control-mutation";
import type { ControlRole } from "@kiji-kinetics/tenancy/data/control-plane";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { errorMessage, isRecord } from "@kiji-kinetics/std";
import {
  activityIdOf,
  beginActivity,
  settleActivity,
  type ActivityCaller,
  type ActivityTurn,
} from "./activity";
import {
  finishOperationDecision,
  operationDigest,
  stageOperationDecision,
  type DecisionReason,
  type DecisionState,
  type OperationDecision,
} from "./decisions";
import type {
  Operation,
  OperationActor,
  OperationContext,
  OperationFact,
  OperationMember,
  OperationRefusalDetail,
} from "./operation";

/**
 * The gate of every operation (FND-12). Each caller passes it: a page, a
 * spoken command, the agent, a script and a workflow. The steps have one
 * order: the input, the role, a repeated call, the information flow, the
 * decision of a person, the activity line, the run and its outcome.
 */

/**
 * What the exit check says about the input (FND-07). `asks`: the person who
 * asked may allow this exact step. `approval`: a rule of the Organisation
 * wants an approval for the capability. `refused`: nobody may allow it.
 */
export type FlowAnswer = "passes" | "asks" | "approval" | "refused";

export type GateCall<Bindings> = Readonly<{
  operation: Operation<Bindings>;
  value: unknown;
  actor: OperationActor;
  context: Omit<OperationContext<Bindings>, "actor">;
  /** The reader of the activity line, as the Case journal names it. */
  readerKey: string;
  turn: ActivityTurn | null;
  /**
   * The information flow check of an agent's turn. A page and a spoken
   * command have none: their input is the person's own words.
   */
  flow: ((input: unknown) => Promise<FlowAnswer>) | null;
}>;

export type GateAnswer =
  | Readonly<{
      kind: "done";
      outcome: unknown;
      input: unknown;
      activityId: string;
    }>
  | Readonly<{
      kind: "staged";
      /** `waiting`, or the end of a decision that a repeated call finds. */
      state: DecisionState;
      activityId: string;
      decisionId: string;
      digest: string;
      facts: readonly OperationFact[];
      reason: DecisionReason;
      /** Null: each person with the role decides. */
      askerPersonId: string | null;
      expiresAt: number;
    }>
  | Readonly<{
      kind: "refused";
      code: string;
      detail?: OperationRefusalDetail;
    }>
  | Readonly<{ kind: "invalid"; detail: string }>
  | Readonly<{ kind: "forbidden"; because: "role" | "human_only" | "flow" }>
  /** The same key with another input. */
  | Readonly<{ kind: "conflict" }>
  /** Nothing changed: a service did not answer before the change. */
  | Readonly<{ kind: "unavailable" }>
  /** The step started, and nobody knows if the change happened. */
  | Readonly<{ kind: "unknown"; activityId: string }>;

const ROLE_RANK: Readonly<Record<ControlRole, number>> = {
  viewer: 0,
  operator: 1,
  admin: 2,
  owner: 3,
};

export function roleReaches(role: ControlRole, lowest: ControlRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[lowest];
}

export async function runOperation<Bindings>(
  call: GateCall<Bindings>,
): Promise<GateAnswer> {
  const { operation, actor, context } = call;
  if (operation.humanOnly !== null && !pressedByPerson(actor))
    return { kind: "forbidden", because: "human_only" };
  const admitted = operation.admit(call.value);
  if (admitted.kind === "invalid") return admitted;
  if (admitted.kind === "refused") return admitted;
  const { input } = admitted;
  if (actor.kind === "person") {
    if (!roleReaches(actor.member.role, operation.authority.role))
      return { kind: "forbidden", because: "role" };
    // A repeated call gets the first outcome. It asks nobody again.
    const replay = await readReceipt(operation, context, actor.member, input);
    if (replay !== null) return replay;
  }
  const flow = call.flow === null ? "passes" : await call.flow(input);
  if (flow === "refused") return { kind: "forbidden", because: "flow" };
  const reason = whyDecide(call, flow);
  // The values of the card come first: a read that fails here changed nothing.
  const facts = reason === null ? null : await readFacts(call, input);
  if (reason !== null && facts === null) return { kind: "unavailable" };
  const activity = await beginActivity({
    scope: context.scope,
    key: lineKey(operation, context.key),
    caller: callerOf(actor),
    personId: actor.kind === "person" ? actor.member.personId : null,
    readerKey: call.readerKey,
    what: {
      kind: "operation",
      operation: operation.id,
      subject: operation.subject(input, null),
      readRole: operation.authority.readRole,
    },
    turn: call.turn,
  });
  if (reason !== null && facts !== null)
    return stage(call, input, { reason, facts }, activity);
  // `whyDecide` always asks for a run with no person.
  if (actor.kind !== "person") throw new Error("A workflow cannot run a step");
  return execute(operation, { ...context, actor }, input, activity);
}

/**
 * Runs the frozen input of a decision that a person allowed. The gate checks
 * the role of that person again. The person who allows is the one who acts.
 */
export async function runAllowedOperation<Bindings>(
  operation: Operation<Bindings>,
  decision: OperationDecision,
  context: Omit<OperationContext<Bindings>, "key">,
): Promise<GateAnswer> {
  const { activityId } = decision;
  const answer = await execute(
    operation,
    { ...context, key: decision.decisionId },
    decision.input,
    {
      activityId,
      settle: (outcome) =>
        settleActivity(context.scope, activityId, outcome, Date.now()),
    },
  );
  await finishOperationDecision(context.scope, decision.decisionId, {
    state:
      answer.kind === "done"
        ? "done"
        : answer.kind === "unknown"
          ? "unknown"
          : "refused",
    refusalCode:
      answer.kind === "refused"
        ? answer.code
        : answer.kind === "unavailable"
          ? "unavailable"
          : null,
  });
  return answer;
}

/** The activity line of a step, and the function that writes its outcome. */
type Line = Awaited<ReturnType<typeof beginActivity>>;

function lineKey(operation: Pick<Operation, "id">, key: string) {
  return ["operation", operation.id, key];
}

function pressedByPerson(actor: OperationActor): boolean {
  return actor.kind === "person" && actor.through === "page";
}

function callerOf(actor: OperationActor): ActivityCaller {
  return actor.kind === "workflow" ? "workflow" : actor.through;
}

/** Null when the step runs at once. */
function whyDecide<Bindings>(
  call: GateCall<Bindings>,
  flow: FlowAnswer,
): DecisionReason | null {
  // The press on a page is the decision of that person.
  if (pressedByPerson(call.actor)) return null;
  if (flow === "asks") return "flow";
  if (flow === "approval") return "policy";
  return call.actor.kind === "workflow" || call.operation.level >= 2
    ? "level"
    : null;
}

/** The values before and after the step, or null when a read failed. */
async function readFacts<Bindings>(
  { operation, actor, context: { env, scope, now, guard } }: GateCall<Bindings>,
  input: unknown,
): Promise<readonly OperationFact[] | null> {
  try {
    return await operation.facts({ env, scope, actor, now, guard }, input);
  } catch (error) {
    traceWarn("operation.facts_failed", {
      requestId: newRequestId(),
      operation: operation.id,
      error: errorMessage(error),
    });
    return null;
  }
}

async function stage<Bindings>(
  { operation, actor, context, turn }: GateCall<Bindings>,
  input: unknown,
  {
    reason,
    facts,
  }: Readonly<{
    reason: DecisionReason;
    facts: readonly OperationFact[];
  }>,
  activity: Line,
): Promise<GateAnswer> {
  const { scope, now } = context;
  // Level 3 and a policy ask each person with the role. A flow question is
  // about what the asker saw, so only the asker answers it.
  const askerPersonId =
    actor.kind === "person" &&
    (reason === "flow" || (reason === "level" && operation.level <= 2))
      ? actor.member.personId
      : null;
  const staged = await stageOperationDecision(
    scope,
    {
      operation: operation.id,
      input,
      facts,
      level: operation.level,
      reason,
      askerPersonId,
      role: operation.authority.role,
      caseId: turn?.caseId ?? null,
      activityId: activity.activityId,
    },
    now,
  );
  // A call that runs again can find its decision answered. The line then
  // keeps the end that the answer wrote.
  if (staged.state === "waiting")
    await activity.settle({
      status: "staged",
      reference: { kind: "decision", id: staged.decisionId },
    });
  return {
    kind: "staged",
    state: staged.state,
    activityId: activity.activityId,
    decisionId: staged.decisionId,
    digest: await operationDigest(operation.id, input),
    facts,
    reason,
    askerPersonId,
    expiresAt: staged.expiresAt,
  };
}

async function execute<Bindings>(
  operation: Operation<Bindings>,
  context: OperationContext<Bindings>,
  input: unknown,
  { activityId, settle }: Line,
): Promise<GateAnswer> {
  let result;
  try {
    result = await operation.run(context, input);
  } catch (error) {
    // The line keeps `unknown`: the change possibly happened.
    traceWarn("operation.outcome_unknown", {
      requestId: newRequestId(),
      operation: operation.id,
      error: errorMessage(error),
    });
    return { kind: "unknown", activityId };
  }
  if (result.kind !== "done") {
    await settle({ status: "failed", reference: null });
    return result;
  }
  // The change happened. A record that fails now must not say otherwise.
  const { outcome } = result;
  const records = await Promise.allSettled([
    settle({
      status: "done",
      reference: null,
      subject: operation.subject(input, outcome),
    }),
    writeReceipt(operation, context, input, outcome),
  ]);
  for (const record of records)
    if (record.status === "rejected")
      traceWarn("operation.record_failed", {
        requestId: newRequestId(),
        operation: operation.id,
        error: errorMessage(record.reason),
      });
  return { kind: "done", outcome, input, activityId };
}

/** The receipt of an operation: one for a person, an operation and a key. */
function receiptScope(
  operation: Pick<Operation, "id">,
  organisationId: string,
  member: OperationMember,
) {
  return {
    userId: member.userId,
    organisationScope: organisationId,
    route: "operations",
    operation: operation.id,
  };
}

async function readReceipt<Bindings>(
  operation: Operation<Bindings>,
  context: Omit<OperationContext<Bindings>, "actor">,
  member: OperationMember,
  input: unknown,
): Promise<GateAnswer | null> {
  const replay = await readControlMutationReplay({
    db: context.scope.database,
    scope: receiptScope(operation, context.scope.organisationId, member),
    boundary: {
      kind: "unversioned",
      idempotencyKey: context.key,
      requestHash: await operationDigest(operation.id, input),
    },
  });
  if (replay.kind === "absent") return null;
  if (replay.kind === "conflict") return { kind: "conflict" };
  const { responseBody } = replay.receipt;
  if (!isRecord(responseBody) || !("outcome" in responseBody))
    throw new Error("Operation receipt is invalid");
  return {
    kind: "done",
    outcome: responseBody.outcome,
    input,
    activityId: await activityIdOf(lineKey(operation, context.key)),
  };
}

async function writeReceipt<Bindings>(
  operation: Operation<Bindings>,
  context: OperationContext<Bindings>,
  input: unknown,
  outcome: unknown,
): Promise<void> {
  const { member } = context.actor;
  await prepareControlMutationReceipt(context.scope.database, {
    scope: receiptScope(operation, context.scope.organisationId, member),
    boundary: {
      kind: "unversioned",
      idempotencyKey: context.key,
      requestHash: await operationDigest(operation.id, input),
    },
    identity: newControlMutationIdentity({
      portalSubjectHash: await hashPortalSubject("control", member.userId),
      causationId: context.key,
      now: context.now,
    }),
    responseStatus: 200,
    responseBody: { outcome },
  }).run();
}
