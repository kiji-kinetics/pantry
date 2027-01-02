import { SLACK_TURN_PREFIX } from "@kiji-kinetics/agent/actors/session/turn-tool-offers";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  APPROVAL_FOLLOW_UP_TEXT_LIMIT,
  approvalFollowUpId,
  type ApprovalFollowUp,
  type ApprovalOutcome,
} from "@kiji-kinetics/conversation/actors/case/approval-follow-up";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type {
  OperationDecider,
  OperationEnd,
  OperationNews,
} from "@kiji-kinetics/operations/answer";
import type { OperationDecision } from "@kiji-kinetics/operations/decisions";
import type { Operation } from "@kiji-kinetics/operations/operation";
import { errorMessage } from "@kiji-kinetics/std";
import { keepSlackTurnCommand } from "../actors/harness-follow-up";
import { turnOfStoredFlow } from "./operation-flow";

export type StagedCardPlace = "chat" | "thread" | "portal";

export function operationCardRequestId(decisionId: string): string {
  return decisionId.replace(/^dec_/u, "");
}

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
    traceWarn("operation.card_not_posted", {
      requestId: newRequestId(),
      decision_id: decisionId,
      error: errorMessage(error).slice(0, 500),
    });
    return "portal";
  }
}

export const OPERATION_CARD_FALLBACK =
  "A step of Sous Chef waits for a person. Open Today in the Portal to see it.";

const OUTCOME: Readonly<Record<OperationNews, ApprovalOutcome>> = {
  done: "applied",
  refused: "failed",
  unknown: "unknown",
  denied: "rejected",
  undone: "undone",
};

const NOT_AGAIN =
  "Do not ask for the same change again unless the person asks for it.";

const END: Readonly<Record<OperationNews, readonly [string, string]>> = {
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
  undone: [
    "A person allowed it, and the change happened. Then the same person took it back with Undo, so the change does not stand now.",
    NOT_AGAIN,
  ],
};

async function operationFollowUp(
  operation: Pick<Operation<Env>, "id" | "readBack" | "next">,
  decision: OperationDecision,
  end: OperationNews,
): Promise<ApprovalFollowUp | null> {
  const turn = decision.flow === null ? null : turnOfStoredFlow(decision.flow);
  if (turn === null || decision.caseId === null) return null;
  const [happened, again] = END[end];
  const next =
    end === "done" && operation.next !== null
      ? ` After this step: ${operation.next}`
      : "";
  const check =
    end === "done"
      ? ` first read the result with ${operation.readBack} and compare it with what the person asked for. Then`
      : "";
  const write = (after: string): string =>
    `Approval card decided. Earlier in this chat you asked for the step "${operation.id}", and it waited for a person (decision ${decision.decisionId}, activity ${decision.activityId}). ${happened} This is the state now: a line that says staged was written before it. Tell the person this result in one or two sentences. If you need the state of the step, call activity_read with id (this activity id or this decision id). For the values of the record, call ${operation.readBack}. commerce_action_read reads no step of an operation.${after} Then read the earlier requests of this chat: if the task has a step left, do that step now. When you have no step left,${check} tell the person what of the task still waits for them, such as another card or an order that they must place. ${again}`;
  const full = write(next);
  return {
    followUpId:
      end === "undone"
        ? await approvalFollowUpId(`undo:${decision.decisionId}`)
        : operationCardRequestId(decision.decisionId),
    caseId: decision.caseId,
    outcome: OUTCOME[end],
    text: full.length <= APPROVAL_FOLLOW_UP_TEXT_LIMIT ? full : write(""),
    ...turn,
  };
}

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
    if (end !== "undone") await surfaces.showOnCard(env, scope, decision, end);
    if (end === "values_changed") return;
    const followUp = await operationFollowUp(operation, decision, end);
    if (followUp !== null) await surfaces.startFollowUp(env, scope, followUp);
  };
}
