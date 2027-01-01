import {
  hashPortalSubject,
  newControlMutationIdentity,
  prepareControlMutationReceipt,
  readControlMutationReplay,
} from "@kiji-kinetics/tenancy/data/control-mutation";
import {
  listOrganisationMembers,
  roleReaches,
  type ControlRole,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn, withSpan } from "@kiji-kinetics/kernel/observability";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { memberHasCapability } from "@kiji-kinetics/control/worker/authorization";
import { factTexts } from "@kiji-kinetics/control-api";
import { assertNever, errorMessage, isRecord, sleep } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  activityIdOf,
  beginActivity,
  reopenFailedActivity,
  settleActivity,
  type ActivityCaller,
  type ActivityTurn,
} from "./activity";
import {
  NO_TWINS,
  answerOperationDecision,
  decisionDigest,
  finishOperationDecision,
  openTwins,
  operationDigest,
  passDecisionOn,
  refreshDecisionFacts,
  runKeyOf,
  stageOperationDecision,
  takeForRecovery,
  undoKeyOf,
  type DecisionEnd,
  type DecisionIn,
  type DecisionProof,
  type DecisionReason,
  type DecisionState,
  type OpenTwins,
  type OperationDecision,
  type PassedOnDecision,
} from "./decisions";
import {
  decideRoleOf,
  levelOf,
  onlyAskerDecides,
  requiredMemberGrant,
  undoStepOf,
  type DecisionLevel,
  type Operation,
  type OperationActor,
  type OperationContext,
  type OperationCard,
  type OperationCardContext,
  type OperationFact,
  type OperationMember,
  type OperationRefusalDetail,
} from "./operation";

export type FlowAnswer =
  "passes" | "asks" | "approval" | "refused" | "no_account_right";

export type FlowCheck = Readonly<{ answer: FlowAnswer; context: string }>;

export type GateCall<Bindings> = Readonly<{
  operation: Operation<Bindings>;
  value: unknown;
  actor: OperationActor;
  context: Omit<OperationContext<Bindings>, "actor">;
  readerKey: string;
  turn: ActivityTurn | null;
  flow: ((input: unknown) => Promise<FlowCheck>) | null;
  undoes?: string;
}>;

export type GateAnswer =
  | Readonly<{
      kind: "done";
      outcome: unknown;
      input: unknown;
      activityId: string;
      recovered?: string;
    }>
  | (Readonly<{
      kind: "staged";
      state: DecisionState;
      activityId: string;
      decisionId: string;
      digest: string;
      facts: readonly OperationFact[];
      level: DecisionLevel;
      reason: DecisionReason;
      role: ControlRole;
      expiresAt: number;
    }> &
      (
        | Readonly<{
            askerPersonId: string;
            passesOn: boolean;
          }>
        | Readonly<{ askerPersonId: null; passesOn: false }>
      ))
  | Readonly<{
      kind: "refused";
      code: string;
      detail?: OperationRefusalDetail;
    }>
  | Readonly<{ kind: "invalid"; detail: string }>
  | Readonly<{
      kind: "forbidden";
      because:
        "role" | "grant" | "human_only" | "flow" | "account" | "asker_only";
    }>
  | Readonly<{ kind: "conflict" }>
  | Readonly<{ kind: "unavailable" }>
  | Readonly<{ kind: "unknown"; activityId: string }>;

type RunAnswer = Variant<
  GateAnswer,
  "done" | "refused" | "unavailable" | "unknown"
>;

export async function hasOperationGrant(
  operation: Pick<Operation, "authority">,
  scope: OrganisationExecutionScope,
  membership: OperationMember,
): Promise<boolean> {
  const grant = requiredMemberGrant(operation, membership.role);
  return (
    grant === null ||
    memberHasCapability(
      {
        organisationId: scope.organisationId,
        executionScope: scope,
        membership,
      },
      grant,
    )
  );
}

export function runOperation<Bindings>(
  call: GateCall<Bindings>,
): Promise<GateAnswer> {
  return withSpan(
    "operation",
    { "pantry.operation": call.operation.id },
    async (span) => {
      const answer = await passGate(call);
      span.note({ "pantry.outcome": answer.kind });
      return answer;
    },
  );
}

async function passGate<Bindings>(
  call: GateCall<Bindings>,
): Promise<GateAnswer> {
  const { operation, actor, context } = call;
  if (operation.humanOnly !== null && !pressedByPerson(actor))
    return { kind: "forbidden", because: "human_only" };
  const admitted = operation.admit(call.value);
  if (admitted.kind === "invalid") return admitted;
  if (admitted.kind === "refused") return admitted;
  const { input } = admitted;
  const undoes = call.undoes ?? null;
  const run =
    undoes === null ? context : { ...context, key: undoKeyOf(undoes) };
  if (actor.kind === "person") {
    if (!roleReaches(actor.member.role, operation.authority.role))
      return { kind: "forbidden", because: "role" };
    if (!(await hasOperationGrant(operation, context.scope, actor.member)))
      return { kind: "forbidden", because: "grant" };
    const replay = await readReceipt(operation, run, actor.member, input);
    if (replay !== null) return replay;
  }
  const flow = call.flow === null ? null : await call.flow(input);
  if (flow?.answer === "refused") return { kind: "forbidden", because: "flow" };
  if (flow?.answer === "no_account_right")
    return { kind: "forbidden", because: "account" };
  if (
    onlyAskerDecides(operation) &&
    (actor.kind !== "person" || flow?.answer === "approval")
  )
    return { kind: "forbidden", because: "asker_only" };
  const { readRole } = operation.authority;
  const reason = whyDecide(call, input, flow?.answer ?? "passes");
  const [card, twins] = await Promise.all([
    reason === null ? null : readCard(operation, call, input),
    decidesByPress(actor, operation)
      ? NO_TWINS
      : openTwins(
          context.scope,
          {
            operation: operation.id,
            input,
            caseId: call.turn?.caseId ?? null,
            requestedByPersonId:
              actor.kind === "person" ? actor.member.personId : null,
            undoes,
          },
          context.now,
        ),
  ]);
  if (card?.kind === "unavailable") return card;
  const { lost } = twins;
  if (lost !== null) {
    const found = await recoverStep(call, lost, reason, card);
    if (found !== null) return found;
    if (operation.repeat === "key")
      return { kind: "unknown", activityId: lost.activityId };
  }
  const activity = await beginActivity({
    scope: context.scope,
    key: lineKey(operation, context.key),
    caller: callerOf(actor),
    personId: actor.kind === "person" ? actor.member.personId : null,
    screenName:
      actor.kind === "person" ? (actor.member.screen?.name ?? null) : null,
    readerKey: call.readerKey,
    what: {
      kind: "operation",
      operation: operation.id,
      subject: operation.subject(input, null),
      readRole: readRole === "asker" ? null : readRole,
    },
    turn: call.turn,
  });
  if (card?.kind === "refused") {
    await activity.settle({ status: "failed", reference: null });
    return card;
  }
  if (card?.kind === "unchanged" && actor.kind === "person")
    return recordOutcome(
      operation,
      { ...run, actor },
      input,
      activity,
      card.outcome,
    );
  if (reason !== null && card !== null)
    return stage(
      call,
      input,
      { reason, facts: card.facts, flow: flow?.context ?? null },
      twins.waiting,
      activity,
    );
  if (actor.kind !== "person") throw new Error("A workflow cannot run a step");
  const execution = { ...run, actor };
  return operation.destination === null || activity.isNew
    ? execute(operation, execution, input, activity)
    : executeAfterTwin(operation, execution, input, activity);
}

const TWIN_WAITS_MS = [200, 400, 800, 1_600, 3_000];

async function executeAfterTwin<Bindings>(
  operation: Operation<Bindings>,
  context: OperationContext<Bindings>,
  input: unknown,
  activity: Line,
): Promise<GateAnswer> {
  const { scope, actor } = context;
  const { activityId } = activity;
  for (const wait of [0, ...TWIN_WAITS_MS]) {
    await sleep(wait);
    const answer = await readReceipt(operation, context, actor.member, input);
    if (answer !== null) return answer;
    if (await reopenFailedActivity(scope, activityId))
      return execute(operation, context, input, activity);
  }
  return { kind: "unknown", activityId };
}

async function recoverStep<Bindings>(
  { operation, actor, context }: GateCall<Bindings>,
  lost: DecisionIn<"allowed" | "unknown">,
  reason: DecisionReason | null,
  card: OperationCard<string, unknown> | null,
): Promise<GateAnswer | null> {
  const unknown = { kind: "unknown", activityId: lost.activityId } as const;
  if (lost.state === "allowed") return unknown;
  if (actor.kind !== "person") return null;
  if (reason === "policy" && lost.level < 3) return null;
  if (reason === "flow" && lost.askerPersonId !== actor.member.personId)
    return null;
  const { scope, now } = context;
  const members = await listOrganisationMembers({
    db: scope.database,
    organisationId: scope.organisationId,
  });
  const decider = members.find(({ userId }) => userId === lost.decidedByUserId);
  if (
    decider === undefined ||
    !roleReaches(decider.role, lost.role) ||
    !(await hasOperationGrant(operation, scope, decider))
  )
    return null;
  const today =
    card ?? (await readCard(operation, { actor, context }, lost.input));
  if (today.kind === "unavailable") return today;
  if (today.kind === "card" && !allowedOrMade(today.facts, lost.facts))
    return null;
  const taken = await takeForRecovery(scope, lost, now);
  if (taken === null) return unknown;
  const answer = await runAllowed(operation, taken, today, {
    ...context,
    actor: { kind: "person", member: decider, through: "page" },
  });
  if (answer.kind !== "done") return answer;
  if (lost.undoes === null)
    await keepRecords(operation, [
      writeReceipt(
        operation,
        { ...context, actor },
        lost.input,
        answer.outcome,
        answer.activityId,
      ),
    ]);
  return { ...answer, recovered: lost.decisionId };
}

function allowedOrMade(
  today: readonly OperationFact[],
  allowed: readonly OperationFact[],
): boolean {
  const seen = new Set(allowed.map((fact) => JSON.stringify(fact)));
  return today.every(
    (fact) =>
      seen.has(JSON.stringify(fact)) ||
      (fact.before !== null && factTexts(fact, "en").from === null),
  );
}

export type AllowRefusal = "asker_role_lost" | "flow_refused";

export type AllowAnswer =
  | RunAnswer
  | Readonly<{ kind: "values_changed"; decision: DecisionIn<"waiting"> }>
  | Readonly<{ kind: "not_waiting" }>
  | Readonly<{ kind: "not_checked" }>
  | Readonly<{ kind: "passed_on"; decision: PassedOnDecision }>
  | Readonly<{ kind: "stopped"; because: AllowRefusal }>;

export async function allowOperation<Bindings>(
  operation: Operation<Bindings>,
  decision: OperationDecision,
  allow: Readonly<{
    context: Omit<OperationContext<Bindings>, "key">;
    digest: string;
    proof: DecisionProof;
    flow: (stored: string) => Promise<FlowAnswer>;
  }>,
): Promise<AllowAnswer> {
  const { context, digest, proof } = allow;
  const { scope, actor, now } = context;
  if (decision.state !== "waiting") return { kind: "not_waiting" };
  if (digest !== decision.digest) return { kind: "values_changed", decision };
  const answer = {
    userId: actor.member.userId,
    screenId: actor.member.screen?.screenId ?? null,
    proof,
    now,
  };
  const because = await whyStop(operation, decision, allow);
  if (because !== null) {
    const stopped = await answerOperationDecision(
      scope,
      decision,
      "allowed",
      answer,
    );
    if (stopped === null) return { kind: "not_waiting" };
    await finishOperationDecision(scope, stopped, {
      state: "refused",
      refusalCode: because,
    });
    await settleActivity(
      scope,
      decision.activityId,
      { status: "failed", reference: null },
      now,
    );
    return { kind: "stopped", because };
  }
  const card = await readCard(operation, { actor, context }, decision.input);
  if (card.kind === "unavailable") return { kind: "not_checked" };
  if (card.kind === "card") {
    const { facts } = card;
    const today = await decisionDigest({ ...decision, facts });
    if (today !== decision.digest) {
      await refreshDecisionFacts(scope, decision, facts, today);
      return {
        kind: "values_changed",
        decision: { ...decision, facts, digest: today },
      };
    }
  }
  if (!roleReaches(actor.member.role, decideRoleOf(operation))) {
    const passed = await passDecisionOn(scope, decision, now);
    return passed === null
      ? { kind: "not_waiting" }
      : { kind: "passed_on", decision: passed };
  }
  const answered = await answerOperationDecision(
    scope,
    decision,
    "allowed",
    answer,
  );
  return answered === null
    ? { kind: "not_waiting" }
    : runAllowed(operation, answered, card, context);
}

async function whyStop<Bindings>(
  operation: Operation<Bindings>,
  decision: OperationDecision,
  {
    context: { scope, actor },
    flow,
  }: Pick<Parameters<typeof allowOperation<Bindings>>[2], "context" | "flow">,
): Promise<AllowRefusal | null> {
  const askerId = decision.requestedByPersonId;
  if (askerId !== null && askerId !== actor.member.personId) {
    const members = await listOrganisationMembers({
      db: scope.database,
      organisationId: scope.organisationId,
    });
    const asker = members.find((member) => member.personId === askerId);
    if (
      asker === undefined ||
      !roleReaches(asker.role, operation.authority.role) ||
      !(await hasOperationGrant(operation, scope, asker))
    )
      return "asker_role_lost";
  }
  if (decision.flow === null) return null;
  const answer = await flow(decision.flow);
  return answer === "refused" ||
    answer === "no_account_right" ||
    (answer === "asks" &&
      askerId !== actor.member.personId &&
      decision.decider !== "role_after_asker")
    ? "flow_refused"
    : null;
}

async function runAllowed<Bindings>(
  operation: Operation<Bindings>,
  decision: DecisionIn<"allowed">,
  card: OperationCard<string, unknown>,
  context: Omit<OperationContext<Bindings>, "key">,
): Promise<RunAnswer> {
  const { activityId } = decision;
  const activity: Line = {
    activityId,
    settle: (outcome) =>
      settleActivity(context.scope, activityId, outcome, Date.now()),
  };
  const execution = { ...context, key: runKeyOf(decision) };
  const answer =
    card.kind === "unchanged"
      ? await recordOutcome(
          operation,
          execution,
          decision.input,
          activity,
          card.outcome,
        )
      : await execute(operation, execution, decision.input, activity);
  await finishOperationDecision(context.scope, decision, endOfRun(answer));
  return answer;
}

function endOfRun(answer: RunAnswer): DecisionEnd {
  switch (answer.kind) {
    case "done":
    case "unknown":
      return { state: answer.kind };
    case "refused":
      return { state: "refused", refusalCode: answer.code };
    case "unavailable":
      return { state: "refused", refusalCode: "unavailable" };
    default:
      return assertNever(answer);
  }
}

type Line = Omit<Awaited<ReturnType<typeof beginActivity>>, "isNew">;

function lineKey(operation: Pick<Operation, "id">, key: string) {
  return ["operation", operation.id, key];
}

function pressedByPerson(actor: OperationActor): boolean {
  return actor.kind === "person" && actor.through === "page";
}

function decidesByPress(
  actor: OperationActor,
  operation: Pick<Operation, "authority" | "level">,
): boolean {
  return (
    pressedByPerson(actor) &&
    operation.level !== 4 &&
    reaches(actor, decideRoleOf(operation))
  );
}

function reaches(actor: OperationActor, role: ControlRole): boolean {
  return actor.kind === "person" && roleReaches(actor.member.role, role);
}

function callerOf(actor: OperationActor): ActivityCaller {
  return actor.kind === "workflow" ? "workflow" : actor.through;
}

function whyDecide<Bindings>(
  call: GateCall<Bindings>,
  input: unknown,
  flow: FlowAnswer,
): DecisionReason | null {
  if (decidesByPress(call.actor, call.operation)) return null;
  if (flow === "asks") return "flow";
  if (flow === "approval") return "policy";
  if (call.actor.kind === "workflow") return "level";
  const { level } = call.operation;
  if (typeof level === "function")
    return level(input) === "immediate" ? null : "level";
  return level >= 2 ? "level" : null;
}

async function readCard<Bindings>(
  operation: Operation<Bindings>,
  {
    actor,
    context: { env, scope, now, guard },
  }: Readonly<{
    actor: OperationActor;
    context: Omit<OperationCardContext<Bindings>, "actor">;
  }>,
  input: unknown,
): Promise<OperationCard<string, unknown> | Readonly<{ kind: "unavailable" }>> {
  try {
    return await operation.card({ env, scope, actor, now, guard }, input);
  } catch (error) {
    traceWarn("operation.card_failed", {
      requestId: newRequestId(),
      operation: operation.id,
      error: errorMessage(error),
    });
    return { kind: "unavailable" };
  }
}

async function stage<Bindings>(
  { operation, actor, context, turn, undoes }: GateCall<Bindings>,
  input: unknown,
  {
    reason,
    facts,
    flow,
  }: Readonly<{
    reason: DecisionReason;
    facts: readonly OperationFact[];
    flow: string | null;
  }>,
  waiting: OpenTwins["waiting"],
  activity: Line,
): Promise<GateAnswer> {
  const { scope, now } = context;
  const { level: baseLevel } = levelOf(operation);
  const level = reason === "policy" && baseLevel < 3 ? 3 : baseLevel;
  const role = decideRoleOf(operation);
  const signsIn = level === 4 && pressedByPerson(actor) && reaches(actor, role);
  const askerPersonId =
    actor.kind === "person" &&
    actor.member.screen === undefined &&
    (reason === "flow" || level <= 2 || signsIn)
      ? actor.member.personId
      : null;
  const same =
    waiting.find(
      (twin) =>
        twin.askerPersonId === askerPersonId ||
        twin.decider === "role_after_asker",
    ) ?? null;
  const staged = await stageOperationDecision(
    scope,
    same,
    {
      operation: operation.id,
      input,
      facts,
      level,
      reason,
      askerPersonId,
      requestedByPersonId:
        actor.kind === "person" ? actor.member.personId : null,
      flow,
      undoes: undoes ?? null,
      role,
      caseId: turn?.caseId ?? null,
      activityId: activity.activityId,
    },
    now,
  );
  if (staged.state === "waiting")
    await activity.settle({
      status: "staged",
      reference: { kind: "decision", id: staged.decisionId },
    });
  const asks =
    askerPersonId === null || same?.decider === "role_after_asker"
      ? ({ askerPersonId: null, passesOn: false } as const)
      : {
          askerPersonId,
          passesOn:
            actor.kind === "person" && !roleReaches(actor.member.role, role),
        };
  return {
    kind: "staged",
    state: staged.state,
    activityId: activity.activityId,
    decisionId: staged.decisionId,
    digest: staged.digest,
    facts,
    level,
    reason,
    ...asks,
    role,
    expiresAt: staged.expiresAt,
  };
}

async function execute<Bindings>(
  operation: Operation<Bindings>,
  context: OperationContext<Bindings>,
  input: unknown,
  activity: Line,
): Promise<RunAnswer> {
  let result;
  try {
    result = await operation.run(context, input);
  } catch (error) {
    traceWarn("operation.outcome_unknown", {
      requestId: newRequestId(),
      operation: operation.id,
      error: errorMessage(error),
    });
    return { kind: "unknown", activityId: activity.activityId };
  }
  if (result.kind !== "done") {
    await activity.settle({ status: "failed", reference: null });
    return result;
  }
  return recordOutcome(operation, context, input, activity, result.outcome);
}

async function recordOutcome<Bindings>(
  operation: Operation<Bindings>,
  context: OperationContext<Bindings>,
  input: unknown,
  { activityId, settle }: Line,
  outcome: unknown,
): Promise<Variant<GateAnswer, "done">> {
  await keepRecords(operation, [
    settle({
      status: "done",
      reference: null,
      subject: operation.subject(input, outcome),
    }),
    writeReceipt(operation, context, input, outcome, activityId),
  ]);
  return { kind: "done", outcome, input, activityId };
}

async function keepRecords(
  { id }: Pick<Operation, "id">,
  writes: readonly Promise<void>[],
): Promise<void> {
  for (const record of await Promise.allSettled(writes))
    if (record.status === "rejected")
      traceWarn("operation.record_failed", {
        requestId: newRequestId(),
        operation: id,
        error: errorMessage(record.reason),
      });
}

export const OPERATION_RECEIPTS = "operations";

function receiptScope(
  operation: Pick<Operation, "id">,
  organisationId: string,
  member: OperationMember,
) {
  return {
    userId: member.userId,
    organisationScope: organisationId,
    route: OPERATION_RECEIPTS,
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
    activityId:
      typeof responseBody.activityId === "string"
        ? responseBody.activityId
        : await activityIdOf(lineKey(operation, context.key)),
  };
}

export async function readDecisionOutcome<Bindings>(
  operation: Operation<Bindings>,
  decision: Pick<OperationDecision, "decisionId" | "undoes" | "input">,
  member: OperationMember,
  context: Omit<OperationContext<Bindings>, "actor" | "key">,
): Promise<Variant<GateAnswer, "done"> | null> {
  const receipt = await readReceipt(
    operation,
    { ...context, key: runKeyOf(decision) },
    member,
    decision.input,
  );
  return receipt?.kind === "done" ? receipt : null;
}

async function writeReceipt<Bindings>(
  operation: Operation<Bindings>,
  context: OperationContext<Bindings>,
  input: unknown,
  outcome: unknown,
  activityId: string,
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
    responseBody: {
      outcome,
      activityId,
      undo: undoStepOf(operation, input, outcome),
      screenId: member.screen?.screenId ?? null,
    },
  }).run();
}
