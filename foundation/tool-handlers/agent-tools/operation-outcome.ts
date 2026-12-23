import { SLACK_TURN_PREFIX } from "@kiji-kinetics/agent/actors/session/turn-tool-offers";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type {
  ApprovalFollowUp,
  ApprovalOutcome,
} from "@kiji-kinetics/conversation/actors/case/approval-follow-up";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type {
  OperationDecider,
  OperationEnd,
} from "@kiji-kinetics/operations/answer";
import type { OperationDecision } from "@kiji-kinetics/operations/decisions";
import type { Operation } from "@kiji-kinetics/operations/operation";
import { errorMessage } from "@kiji-kinetics/std";
import { keepSlackTurnCommand } from "../actors/harness-follow-up";
import { turnOfStoredFlow } from "./operation-flow";

/**
 * Where a step of an agent asks its person, and how the agent learns the end
 * (FND-12). Both use the parts of the approval cards of commerce (COM-05): a
 * card in the thread of the turn, and one follow-up turn after the answer.
 */

/** `chat`: the Portal chat shows a card. `thread`: a card is in the thread. */
export type StagedCardPlace = "chat" | "thread" | "portal";

/** The follow-up of a decision and its kept Slack command have one id. */
export function operationCardRequestId(decisionId: string): string {
  return decisionId.replace(/^dec_/u, "");
}

/**
 * Shows the question in the place where the person asked, or its end when the
 * agent found it. The Portal chat reads its cards itself.
 */
export async function showOperationCard(
  context: Pick<SessionToolContext, "env" | "execution" | "lease">,
  decisionId: string,
  step: "waiting" | "done",
): Promise<StagedCardPlace> {
  const { requestAuthority: authority, turn } = context.lease;
  if (authority.kind === "control") return "chat";
  const turnId = String(turn.turnId);
  if (
    (authority.kind !== "direct_conversation" &&
      authority.kind !== "shared_conversation") ||
    !turnId.startsWith(SLACK_TURN_PREFIX)
  )
    return "portal";
  const requestId = operationCardRequestId(decisionId);
  try {
    const { connector, identity } = await keepSlackTurnCommand({
      env: context.env,
      scope: context.execution.scope,
      connectorId: String(authority.connectorId),
      turnId,
      requestId,
      label: "operation card",
    });
    const posted = await connector.noticeSlackPermission({
      identity,
      requestId,
      noticeText: OPERATION_CARD_FALLBACK,
      operationStep: step,
    });
    return posted.ok && posted.value.notice === "posted" ? "thread" : "portal";
  } catch (error) {
    // The decision is stored, so the person can answer it in the Portal.
    traceWarn("operation.card_not_posted", {
      requestId: newRequestId(),
      decision_id: decisionId,
      error: errorMessage(error).slice(0, 500),
    });
    return "portal";
  }
}

/** The text of a card whose decision Slack's delivery cannot read. */
export const OPERATION_CARD_FALLBACK =
  "A step of Sous Chef waits for a person. Open Today in the Portal to see it.";

const OUTCOME: Readonly<Record<OperationEnd, ApprovalOutcome>> = {
  done: "applied",
  refused: "failed",
  unknown: "unknown",
  denied: "rejected",
};

const NOT_AGAIN =
  "Do not ask for the same change again unless the person asks for it.";

/** What happened, and if the agent may ask for the same step again. */
const END: Readonly<Record<OperationEnd, readonly [string, string]>> = {
  done: ["A person allowed it, and the change happened.", NOT_AGAIN],
  refused: [
    "A person allowed it, but Pantry refused the change. Nothing changed.",
    NOT_AGAIN,
  ],
  unknown: [
    "A person allowed it, but Pantry does not know if the change happened.",
    "Before you tell the person, call the tool of the step one more time with the same input: Pantry then finds the first outcome and makes no second change.",
  ],
  denied: ["A person refused it. Nothing changed.", NOT_AGAIN],
};

/**
 * The turn that tells the agent the end of its step. The text is fixed
 * platform text with ids: it holds no value of the change, which keeps the
 * label of the turn that read it (FND-07). Null when no chat asked.
 */
function operationFollowUp(
  operation: Pick<Operation<Env>, "id" | "readBack">,
  decision: OperationDecision,
  end: OperationEnd,
): ApprovalFollowUp | null {
  const turn = decision.flow === null ? null : turnOfStoredFlow(decision.flow);
  if (turn === null || decision.caseId === null) return null;
  const [happened, again] = END[end];
  return {
    followUpId: operationCardRequestId(decision.decisionId),
    caseId: decision.caseId,
    outcome: OUTCOME[end],
    text: `Approval card decided. Earlier in this chat you asked for the step "${operation.id}", and it waited for a person (decision ${decision.decisionId}, activity ${decision.activityId}). ${happened} This is the state now: a line that says staged was written before it. Tell the person this result in one or two sentences. If you need the values, call activity_read with the activity id, or ${operation.readBack}. Then read the earlier requests of this chat: if the task has a step left, do that step now. ${again}`,
    ...turn,
  };
}

/**
 * Tells the end of a decision: the card in a thread shows the state of now,
 * and the agent gets its turn when the question has its answer.
 */
export function operationTeller(
  surfaces: Readonly<{
    showOnCard: (
      env: Env,
      scope: OrganisationExecutionScope,
      decision: OperationDecision,
      end: OperationEnd | "values_changed",
    ) => Promise<void>;
    startFollowUp: (
      env: Env,
      scope: OrganisationExecutionScope,
      followUp: ApprovalFollowUp,
    ) => Promise<unknown>;
  }>,
): OperationDecider<Env>["tell"] {
  return async (env, scope, { operation, decision, end }) => {
    await surfaces.showOnCard(env, scope, decision, end);
    if (end === "values_changed") return;
    const followUp = operationFollowUp(operation, decision, end);
    if (followUp !== null) await surfaces.startFollowUp(env, scope, followUp);
  };
}
