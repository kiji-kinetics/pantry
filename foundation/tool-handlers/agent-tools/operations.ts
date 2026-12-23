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
import type { Env } from "@kiji-kinetics/kernel/env";
import { activityReaderKey } from "@kiji-kinetics/operations/activity";
import { DECISION_MEANING } from "@kiji-kinetics/operations/decisions";
import { runOperation, type GateAnswer } from "@kiji-kinetics/operations/gate";
import type {
  Operation,
  OperationActor,
  OperationFact,
} from "@kiji-kinetics/operations/operation";
import type { OperationRegistry } from "@kiji-kinetics/operations/registry";
import { assertNever } from "@kiji-kinetics/std";
import { liveDeviceMember, operationFlowAnswer } from "./session-support";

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
    flow: () =>
      operationFlowAnswer(context, {
        capabilityId: operation.authority.capability,
        resourceScope: operation.content.scope,
        readers: operation.content.readers,
      }),
  });
  return toolValue(operation, answer);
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
        facts: answer.facts.map((fact) => ({
          label: fact.label.en,
          before: fact.written === true ? null : english(fact.before),
          after: fact.written === true ? null : english(fact.after),
        })),
        waitsFor:
          answer.askerPersonId === null
            ? `a person with the ${operation.authority.role} role or higher`
            : "the person who asked",
        expiresAt: new Date(answer.expiresAt).toISOString(),
        note:
          answer.state !== "waiting"
            ? `A person answered this step already. ${DECISION_MEANING[answer.state]} Do not call the tool again for the same change.`
            : `Nothing has changed yet. ${STAGED_BECAUSE[answer.reason]} Tell the person what waits, with the values. Pantry runs this exact step after an allow. Do not call the tool again for the same change; activity_read shows the state.`,
      };
    case "unknown":
      return {
        kind: "operation_unknown",
        activityId: answer.activityId,
        operation: operation.id,
        note: `The step started, and Kiji Pantry cannot confirm if the change happened. Do not call this tool again yet. Call ${operation.readBack} first, and call the tool again only if the change is not there.`,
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

function english(value: OperationFact["before"]): string | null {
  return value === null || typeof value === "string" ? value : value.en;
}

const STAGED_BECAUSE = {
  level: "A person confirms this step.",
  policy: "The Organisation wants an approval for this step.",
  flow: "This chat holds content that the readers of that record may not see, or text from outside the Organisation, so the person who asked must allow it.",
} as const;
