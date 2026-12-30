import { factsForAgent } from "@kiji-kinetics/control-api";
import type { ToolCall } from "@kiji-kinetics/agent-tools/define-tool";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import {
  operationToolName,
  type OperationToolValue,
} from "@kiji-kinetics/agent-tools/operations/operations";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  admittedSessionOperation,
  requireSessionExecution,
} from "@kiji-kinetics/agent/actors/session-execution-admission";
import { slackSurfaceParts } from "@kiji-kinetics/authority/slack/surface-parts";
import type { Env } from "@kiji-kinetics/kernel/env";
import { activityReaderKey } from "@kiji-kinetics/operations/activity";
import { DECISION_MEANING } from "@kiji-kinetics/operations/decisions";
import { runOperation, type GateAnswer } from "@kiji-kinetics/operations/gate";
import {
  decideRoleOf,
  type Operation,
  type OperationActor,
  type OperationFact,
} from "@kiji-kinetics/operations/operation";
import type { OperationRegistry } from "@kiji-kinetics/operations/registry";
import { assertNever } from "@kiji-kinetics/std";
import { turnOperationFlow } from "./operation-flow";
import { showOperationCard, type StagedCardPlace } from "./operation-outcome";
import { liveDeviceMember } from "./session-support";

/**
 * The gate for a turn of an agent (FND-12): it resolves for whom the agent
 * acts, gives the exit check of the turn to the gate, and says the answer in
 * words for the agent. A turn of a workflow has no person, so its steps wait
 * for one.
 */
export async function runOperationForEmbeddedHarness(
  registry: OperationRegistry<Env>,
  context: SessionToolContext,
  operationId: string,
  input: unknown,
  call: ToolCall,
): Promise<OperationToolValue> {
  const { env, execution, lease, assignment } = context;
  const operation = registry.find(operationId);
  if (operation === null) throw new Error(`No operation ${operationId}`);
  await requireSessionExecution(execution, lease);
  const actor = await turnActor(context);
  if (actor === null)
    throw new ToolRequestError(
      "The person who asked is not a member of this Organisation now. Nothing changed. Tell the person. Do not retry.",
    );
  const answer = await runOperation<Env>({
    operation,
    value: input,
    actor,
    context: {
      env,
      scope: execution.scope,
      key: `${String(lease.session.sessionId)}:${String(lease.turn.turnId)}:${call.operationId}`,
      now: Date.now(),
      guard: (outbound) => admittedSessionOperation(execution, lease, outbound),
      agent: {
        sessionId: String(assignment.sessionId),
        caseId: String(assignment.caseId),
        assignmentId: String(assignment.assignmentId),
      },
    },
    readerKey: activityReaderKey(lease.requestAuthority),
    turn: {
      caseId: String(assignment.caseId),
      sessionId: String(lease.session.sessionId),
      turnId: String(lease.turn.turnId),
      callId: call.callId,
      executionId:
        call.execution.kind === "code_mode"
          ? call.execution.executionLease.executionId
          : null,
    },
    flow: (admitted) => turnOperationFlow(context, operation, admitted),
  });
  const place =
    answer.kind === "staged" && answer.state === "waiting"
      ? await showOperationCard(context, answer.decisionId, "waiting")
      : "portal";
  // The card in the thread says "not known" until now.
  if (answer.kind === "done" && answer.recovered !== undefined)
    await showOperationCard(context, answer.recovered, "done");
  return toolValue(operation, answer, place);
}

/** For whom the turn acts. Null: a person who is no member now. */
async function turnActor(
  context: SessionToolContext,
): Promise<OperationActor | null> {
  const { execution, lease } = context;
  const authority = lease.requestAuthority;
  if (authority.kind === "workflow")
    return { kind: "workflow", workflowId: authority.workflowId };
  const member = await liveDeviceMember(
    execution.scope.database,
    execution.scope.organisationId,
    lease,
  );
  return member === null ? null : { kind: "person", member, through: "agent" };
}

function toolValue(
  operation: Operation<Env>,
  answer: GateAnswer,
  place: StagedCardPlace,
): OperationToolValue {
  switch (answer.kind) {
    case "done": {
      const { undo } = operation;
      return {
        kind: "operation_done",
        activityId: answer.activityId,
        operation: operation.id,
        outcome: answer.outcome,
        summary: operation.say.en(answer.outcome, answer.input),
        readWith: operation.readBack,
        next: operation.next,
        undo:
          undo.kind === "final"
            ? null
            : {
                tool: operationToolName(undo.id),
                input: undo.input(answer.input, answer.outcome),
              },
      };
    }
    case "staged":
      return {
        kind: "operation_staged",
        activityId: answer.activityId,
        operation: operation.id,
        decisionId: answer.decisionId,
        // Text that a person wrote stays on the card.
        facts: factsForAgent(answer.facts).map(({ label, before, after }) => ({
          label: label.en,
          before: english(before),
          after: english(after),
        })),
        waitsFor:
          answer.askerPersonId === null
            ? `a person with the ${answer.role} role or higher`
            : answer.passesOn
              ? `the person who asked, and then a person with the ${answer.role} role or higher`
              : "the person who asked",
        expiresAt: new Date(answer.expiresAt).toISOString(),
        note:
          answer.state !== "waiting"
            ? `A person answered this step already. ${DECISION_MEANING[answer.state]} Do not call the tool again for the same change.`
            : `Nothing has changed yet. ${STAGED_BECAUSE[answer.reason]}${whoDecides(operation, answer)} ${cardWords(place)} Pantry runs this exact step after an allow, and a new turn then tells you the result. Do not call the tool again for the same change; activity_read shows the state.`,
      };
    case "unknown":
      return {
        kind: "operation_unknown",
        activityId: answer.activityId,
        operation: operation.id,
        note: `The step started, and Kiji Pantry cannot confirm if the change happened. Call this tool one more time with the same input: Kiji Pantry then finds the first outcome and makes no second change. If the answer is the same, call ${operation.readBack} and tell the person what is there.`,
      };
    case "refused": {
      const refusal = operation.refusals[answer.code];
      throw new ToolRequestError(
        `${refusal?.words.en ?? answer.code} Nothing changed. ${refusal?.agent ?? "Tell the person."}${answer.detail === undefined ? "" : ` ${JSON.stringify(answer.detail)}`}`,
      );
    }
    case "invalid":
      throw new ToolRequestError(
        `${answer.detail}. Nothing changed. Correct the input.`,
      );
    case "forbidden":
      throw new ToolRequestError(
        answer.because === "role"
          ? `This step needs the ${operation.authority.role} role or higher, and the person who asked does not have it now. Nothing changed. Tell the person. Do not ask for a permission or retry.`
          : answer.because === "human_only"
            ? "Only a person can do this step, on its page. Nothing changed. Tell the person."
            : answer.because === "account"
              ? "The agent of this chat has no right for the mailbox or number of this step. Nothing changed. Tell the person: an owner or an admin gives that right on the Access page. Do not retry."
              : answer.because === "asker_only"
                ? "Only the person who asked can confirm this step. A rule of the Organisation wants the approval of other people for it, or no person asked. Nothing changed. Tell the person. Do not retry."
                : "This chat holds content that may not go into that record, and nobody can allow it here. Nothing changed. Tell the person.",
      );
    case "conflict":
      throw new Error("Operation key names another input");
    case "unavailable":
      throw new ToolRequestError(
        "The service did not answer before the change. Nothing changed. Try one more time, and then tell the person.",
      );
    default:
      return assertNever(answer);
  }
}

/**
 * For a step with a decide role: the person who asked has no button that runs
 * it, so the agent must not tell them to press one.
 */
function whoDecides(
  operation: Operation<Env>,
  answer: Extract<GateAnswer, Readonly<{ kind: "staged" }>>,
): string {
  if (decideRoleOf(operation) === operation.authority.role) return "";
  return answer.passesOn
    ? ` The person who asked can only allow the content of this chat; a person with the ${answer.role} role or higher then decides the step.`
    : ` Only a person with the ${answer.role} role or higher can allow it: a person with a lower role sees the card and cannot answer it.`;
}

function english(value: OperationFact["before"]): string | null {
  return value === null || typeof value === "string" ? value : value.en;
}

function cardWords(place: StagedCardPlace): string {
  switch (place) {
    case "chat":
      return "This chat shows a card with the values and its buttons. Tell the person in one or two sentences what waits.";
    case "thread":
      return `Kiji Pantry posted a card with the values and its buttons in this thread. Do not give a link. ${slackSurfaceParts.use().cardOnlyReplyInstruction}`;
    case "portal":
      return "The question waits on the Today page of the Portal. Tell the person what waits, with the values.";
    default:
      return assertNever(place);
  }
}

const STAGED_BECAUSE = {
  level: "A person confirms this step.",
  policy: "The Organisation wants an approval for this step.",
  flow: "This chat holds content that the readers of that record may not see, or text from outside the Organisation, so the person who asked must allow it.",
} as const;
