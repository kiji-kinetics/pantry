import {
  hashPortalSubject,
  newControlMutationIdentity,
  prepareControlMutationReceipt,
  readControlMutationReplay,
} from "@kiji-kinetics/tenancy/data/control-mutation";
import {
  listOrganisationMembers,
  type ControlRole,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn, withSpan } from "@kiji-kinetics/kernel/observability";
import { factTexts } from "@kiji-kinetics/control-api";
import { assertNever, errorMessage, isRecord } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  activityIdOf,
  beginActivity,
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
  stageOperationDecision,
  takeForRecovery,
  type DecisionEnd,
  type DecisionIn,
  type DecisionReason,
  type DecisionState,
  type OpenTwins,
  type OperationDecision,
  type PassedOnDecision,
} from "./decisions";
import {
  decideRoleOf,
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

/**
 * The gate of every operation (FND-12). Each caller passes it: a page, a
 * spoken command, the agent, a script and a workflow. The steps have one
 * order: the input, the role, a repeated call, the information flow, a step
 * whose outcome nobody knows, the decision of a person, the activity line, the
 * run and its outcome.
 */

/**
 * What the exit check says about the input (FND-07). `asks`: the person who
 * asked may allow this exact step. `approval`: a rule of the Organisation
 * wants an approval for the capability. `refused`: nobody may allow it.
 * `no_account_right`: the step sends through an account, and the turn that
 * asks holds no right for that account (`OperationDestination`).
 */
export type FlowAnswer =
  "passes" | "asks" | "approval" | "refused" | "no_account_right";

/**
 * The exit check of one call, and its context as text: the authority and the
 * label of the turn. A decision keeps the context, so that the gate makes the
 * same check again after an allow.
 */
export type FlowCheck = Readonly<{ answer: FlowAnswer; context: string }>;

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
  flow: ((input: unknown) => Promise<FlowCheck>) | null;
}>;

export type GateAnswer =
  | Readonly<{
      kind: "done";
      outcome: unknown;
      input: unknown;
      activityId: string;
      /** The decision whose unknown outcome this call found. */
      recovered?: string;
    }>
  | (Readonly<{
      kind: "staged";
      /** `waiting`, or the end of a decision that a repeated call finds. */
      state: DecisionState;
      activityId: string;
      decisionId: string;
      digest: string;
      facts: readonly OperationFact[];
      /** The level of this decision: a rule can raise the one of the operation. */
      level: DecisionLevel;
      reason: DecisionReason;
      /** The lowest role that decides, when no one person does. */
      role: ControlRole;
      expiresAt: number;
    }> &
      (
        | Readonly<{
            askerPersonId: string;
            /**
             * True: the answer of the person who asked does not run the step.
             * Each person with the role then gets the card.
             */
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
      because: "role" | "human_only" | "flow" | "account" | "asker_only";
    }>
  /** The same key with another input. */
  | Readonly<{ kind: "conflict" }>
  /** Nothing changed: a service did not answer before the change. */
  | Readonly<{ kind: "unavailable" }>
  /** The step started, and nobody knows if the change happened. */
  | Readonly<{ kind: "unknown"; activityId: string }>;

type RunAnswer = Variant<
  GateAnswer,
  "done" | "refused" | "unavailable" | "unknown"
>;

const ROLE_RANK: Readonly<Record<ControlRole, number>> = {
  viewer: 0,
  operator: 1,
  admin: 2,
  owner: 3,
};

export function roleReaches(role: ControlRole, lowest: ControlRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[lowest];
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
  if (actor.kind === "person") {
    if (!roleReaches(actor.member.role, operation.authority.role))
      return { kind: "forbidden", because: "role" };
    // A repeated call gets the first outcome. It asks nobody again.
    const replay = await readReceipt(operation, context, actor.member, input);
    if (replay !== null) return replay;
  }
  const flow = call.flow === null ? null : await call.flow(input);
  if (flow?.answer === "refused") return { kind: "forbidden", because: "flow" };
  if (flow?.answer === "no_account_right")
    return { kind: "forbidden", because: "account" };
  // The card of a send goes only to the person who asked. A run with no
  // person, and a rule that wants the approval of other people, have none.
  if (
    operation.destination !== null &&
    (actor.kind !== "person" || flow?.answer === "approval")
  )
    return { kind: "forbidden", because: "asker_only" };
  const reason = whyDecide(call, input, flow?.answer ?? "passes");
  // The reads come first: one that fails here changed nothing.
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
          },
          context.now,
        ),
  ]);
  if (card?.kind === "unavailable") return card;
  const { lost } = twins;
  if (lost !== null) {
    const found = await recoverStep(call, lost, reason, card);
    if (found !== null) return found;
    // A new call has a new key, so only a `value` step is safe to ask again.
    if (operation.repeat === "key")
      return { kind: "unknown", activityId: lost.activityId };
  }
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
  if (card?.kind === "refused") {
    await activity.settle({ status: "failed", reference: null });
    return card;
  }
  if (card?.kind === "unchanged" && actor.kind === "person")
    return recordOutcome(
      operation,
      { ...context, actor },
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
  // `whyDecide` always asks for a run with no person.
  if (actor.kind !== "person") throw new Error("A workflow cannot run a step");
  return execute(operation, { ...context, actor }, input, activity);
}

/**
 * Finds the outcome of a step that a person allowed and that ended with no
 * certain outcome: it runs again with the key of its first run, so it makes no
 * second change (`repeat`). Null when the allow of that time does not hold
 * now: the step needs another decision, the person who allowed it lost the
 * role, or a value is neither the one of the card nor the one after the step.
 */
async function recoverStep<Bindings>(
  { operation, actor, context }: GateCall<Bindings>,
  lost: DecisionIn<"allowed" | "unknown">,
  reason: DecisionReason | null,
  card: OperationCard<string, unknown> | null,
): Promise<GateAnswer | null> {
  const unknown = { kind: "unknown", activityId: lost.activityId } as const;
  // It runs now, in another request.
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
  if (decider === undefined || !roleReaches(decider.role, lost.role))
    return null;
  const today =
    card ?? (await readCard(operation, { actor, context }, lost.input));
  if (today.kind === "unavailable") return today;
  // A step that the store refuses now is safe to run: the store says why, or
  // it gives the outcome of the first run.
  if (today.kind === "card" && !allowedOrMade(today.facts, lost.facts))
    return null;
  const taken = await takeForRecovery(scope, lost, now);
  if (taken === null) return unknown;
  const answer = await runAllowed(operation, taken, today, {
    ...context,
    actor: { kind: "person", member: decider, through: "page" },
  });
  if (answer.kind !== "done") return answer;
  // This call has its own key, and its repeat gets the same outcome.
  await keepRecords(operation, [
    writeReceipt(operation, { ...context, actor }, lost.input, answer.outcome),
  ]);
  return { ...answer, recovered: lost.decisionId };
}

/** Whether each value is the one that the person allowed, or is made already. */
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

/** Why an allowed step did not run: the check after the allow found it. */
export type AllowRefusal = "asker_role_lost" | "flow_refused";

export type AllowAnswer =
  | RunAnswer
  /** A value of the card is different now. The card holds the new values. */
  | Readonly<{ kind: "values_changed"; decision: DecisionIn<"waiting"> }>
  /** Another answer came first, or the time of the question ended. */
  | Readonly<{ kind: "not_waiting" }>
  /** The values of today could not be read. The step waits still. */
  | Readonly<{ kind: "not_checked" }>
  /**
   * The person who asked allowed the content of the chat. The step waits now
   * for each person with the decide role.
   */
  | Readonly<{ kind: "passed_on"; decision: PassedOnDecision }>
  | Readonly<{ kind: "stopped"; because: AllowRefusal }>;

/**
 * Runs the frozen input of a decision that a person allows now. Time passed
 * since the card, so the gate checks each condition again before the change:
 * the role of the person who asked, the information flow and the values that
 * the card showed. The caller checked that the question is for the person who
 * allows, and that person is the one who acts. A person who asked with no
 * decide role allows only the content of the chat: the step then goes to each
 * person with that role.
 */
export async function allowOperation<Bindings>(
  operation: Operation<Bindings>,
  decision: OperationDecision,
  allow: Readonly<{
    context: Omit<OperationContext<Bindings>, "key">;
    /** The digest of the card that the person saw. */
    digest: string;
    factor: "card" | "phrase";
    /** The exit check with the stored context of the turn that asked. */
    flow: (stored: string) => Promise<FlowAnswer>;
  }>,
): Promise<AllowAnswer> {
  const { context, digest, factor } = allow;
  const { scope, actor, now } = context;
  if (decision.state !== "waiting") return { kind: "not_waiting" };
  if (digest !== decision.digest) return { kind: "values_changed", decision };
  const answer = { userId: actor.member.userId, factor, now };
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
  // A step that the store refuses now goes on to its run, which says why.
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
      !roleReaches(asker.role, operation.authority.role)
    )
      return "asker_role_lost";
  }
  if (decision.flow === null) return null;
  const answer = await flow(decision.flow);
  // Only the person who asked can allow what this content asks. A step with
  // a decide role keeps that allow, and a person with the role decides then.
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
  const execution = { ...context, key: decision.decisionId };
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

/** The activity line of a step, and the function that writes its outcome. */
type Line = Awaited<ReturnType<typeof beginActivity>>;

function lineKey(operation: Pick<Operation, "id">, key: string) {
  return ["operation", operation.id, key];
}

function pressedByPerson(actor: OperationActor): boolean {
  return actor.kind === "person" && actor.through === "page";
}

/**
 * Whether the press of this person on a page is the decision. A person below
 * the decide role asks with the press, and a person with that role decides.
 */
function decidesByPress(
  actor: OperationActor,
  operation: Pick<Operation, "authority">,
): boolean {
  return (
    actor.kind === "person" &&
    actor.through === "page" &&
    roleReaches(actor.member.role, decideRoleOf(operation))
  );
}

function callerOf(actor: OperationActor): ActivityCaller {
  return actor.kind === "workflow" ? "workflow" : actor.through;
}

/** Null when the step runs at once. */
function whyDecide<Bindings>(
  call: GateCall<Bindings>,
  input: unknown,
  flow: FlowAnswer,
): DecisionReason | null {
  // The press on a page is the decision of a person whose role may decide.
  if (decidesByPress(call.actor, call.operation)) return null;
  if (flow === "asks") return "flow";
  if (flow === "approval") return "policy";
  if (call.actor.kind === "workflow") return "level";
  const { level } = call.operation;
  if (typeof level === "function")
    return level(input) === "immediate" ? null : "level";
  return level >= 2 ? "level" : null;
}

/** The card of the step as it is today. */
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
  { operation, actor, context, turn }: GateCall<Bindings>,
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
  // An approval rule of the Organisation raises the step to level 3, which
  // asks each person with the role. A flow question is about what the asker
  // saw, so only the asker answers it.
  const baseLevel = typeof operation.level === "number" ? operation.level : 2;
  const level = reason === "policy" && baseLevel < 3 ? 3 : baseLevel;
  const askerPersonId =
    actor.kind === "person" && (reason === "flow" || level <= 2)
      ? actor.member.personId
      : null;
  const role = decideRoleOf(operation);
  // A step that the person who asked allowed already waits for the role: the
  // same call again gets that card, and no second question.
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
      role,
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
    // The line keeps `unknown`: the change possibly happened.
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
    writeReceipt(operation, context, input, outcome),
  ]);
  return { kind: "done", outcome, input, activityId };
}

/** Writes the records of a change that happened. None can undo the answer. */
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
