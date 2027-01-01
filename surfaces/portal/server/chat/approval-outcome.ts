import { CHAT_TEXTS } from "@kiji-kinetics/control-api/texts/chat";
import {
  approvalFollowUpOutcome,
  approvalFollowUpRequestId,
  type ApprovalFollowUp,
  type ApprovalOutcome,
} from "@kiji-kinetics/conversation/actors/case/approval-follow-up";
import {
  eventWakeKind,
  eventWakeRequestId,
  isPantryTurnRequest,
} from "@kiji-kinetics/conversation/actors/case/event-wake";
import {
  addPendingChatInput,
  type Conversation,
} from "@kiji-kinetics/conversation/chat/conversation";
import {
  readConversation,
  saveConversation,
} from "@kiji-kinetics/conversation/chat/store";
import { readTurnConversation } from "@kiji-kinetics/conversation/chat/turn-access";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  EventWake,
  WatchEventKind,
} from "@kiji-kinetics/operations/event-watch";
import { roleMayConfigure } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  authorizeConversationExecution,
  scheduleConversationExecution,
} from "./application";

const chatText = CHAT_TEXTS.text;

const NOTICE: Record<ApprovalOutcome, string> = {
  applied: chatText(
    "The approval card was approved, and the change is applied.",
  ),
  failed: chatText("The approval card was approved, but the change failed."),
  unknown: chatText(
    "The approval card was approved, but Kiji Pantry does not know if the change happened.",
  ),
  rejected: chatText("The approval card was rejected. Nothing changed."),
  expired: chatText(
    "The approval card expired with no decision. Nothing changed.",
  ),
  undone: chatText("A person undid the change that the approval card made."),
};

const WAKE_NOTICE: Record<WatchEventKind, string> = {
  "device_alarm.opened": chatText(
    "An alarm of a device opened. This chat watches for it.",
  ),
  "device_alarm.closed": chatText(
    "An alarm of a device ended. This chat watches for it.",
  ),
  "payment.declined": chatText(
    "A payment was declined. This chat watches for it.",
  ),
  "physics_job.ended": chatText(
    "A robot check ended. This chat watches for it.",
  ),
  "decision.answered": chatText(
    "A person answered a step that waited. This chat watches for it.",
  ),
};

export function pantryTurnNotice(requestId: string): string | null {
  const outcome = approvalFollowUpOutcome(requestId);
  if (outcome !== null) return NOTICE[outcome];
  const kind = eventWakeKind(requestId);
  return kind === null ? null : WAKE_NOTICE[kind];
}

export function startConversationApprovalFollowUp(
  env: Env,
  placement: OrganisationExecutionScope,
  followUp: ApprovalFollowUp,
): Promise<"started" | "none"> {
  return startPantryTurn(env, placement, {
    ...followUp,
    turnKey: followUp.followUpId,
    requestId: approvalFollowUpRequestId(followUp),
    afterRunningTurn: followUp.outcome === "undone",
  });
}

export function startConversationEventWake(
  env: Env,
  placement: OrganisationExecutionScope,
  wake: EventWake,
): Promise<"started" | "none"> {
  return startPantryTurn(env, placement, {
    ...wake,
    turnKey: wake.wakeId,
    requestId: eventWakeRequestId(wake),
    afterRunningTurn: true,
  });
}

const MAX_QUEUED_INPUTS = 8;

async function startPantryTurn(
  env: Env,
  placement: OrganisationExecutionScope,
  input: Readonly<{
    turnKey: string;
    requestId: string;
    text: string;
    sessionId: string;
    turnId: string;
    afterRunningTurn: boolean;
  }>,
): Promise<"started" | "none"> {
  const turn = await readTurnConversation(
    placement.database,
    placement.organisationId,
    input.sessionId,
    input.turnId,
  );
  if (turn === null) return "none";
  const scope = {
    organisationId: placement.organisationId,
    userId: turn.userId,
  };
  const { requestId } = input;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const stored = await readConversation(
      placement.database,
      scope,
      turn.conversationId,
    );
    if (stored === null) return "none";
    if (!holdsPantryTurn(stored.conversation, input.turnKey)) {
      const { work, pendingInputs } = stored.conversation;
      const takesTurn =
        work.kind === "ready" ||
        (input.afterRunningTurn &&
          work.kind === "running" &&
          pendingInputs.length < MAX_QUEUED_INPUTS);
      if (!takesTurn) return "none";
      const allowed = await authorizeConversationExecution(
        env,
        placement,
        scope,
        turn.controlSessionId,
        stored.conversation,
      );
      if (
        !allowed.ok ||
        (!roleMayConfigure(allowed.membership.role) &&
          allowed.access.access.kind !== "workspace_canvas")
      )
        return "none";
      const saved = await saveConversation(
        placement,
        turn.userId,
        addPendingChatInput(stored.conversation, {
          inputId: requestId,
          requestId,
          mode: "next",
          parts: [{ kind: "text", text: input.text }],
          acceptedAt: Date.now(),
        }),
        stored.revision,
      );
      if (saved.kind === "conflict") continue;
      if (saved.kind !== "saved") throw new Error(`pantry_turn_${saved.kind}`);
    }
    await scheduleConversationExecution(env, {
      placement,
      scope,
      controlSessionId: turn.controlSessionId,
      conversation: stored.conversation,
    });
    return "started";
  }
  throw new Error("pantry_turn_conflict");
}

function holdsPantryTurn(conversation: Conversation, turnKey: string): boolean {
  const suffix = `_${turnKey}`;
  const isTurn = (requestId: string) =>
    requestId.endsWith(suffix) && isPantryTurnRequest(requestId);
  return (
    conversation.completedRequests.some(isTurn) ||
    conversation.pendingInputs.some((input) => isTurn(input.requestId)) ||
    conversation.timeline.some((event) => isTurn(event.requestId))
  );
}
