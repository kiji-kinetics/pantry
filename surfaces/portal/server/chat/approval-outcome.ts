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

/**
 * The line that a chat shows in place of the input of a turn that Pantry
 * started. The person did not write that input, so the chat shows what happened
 * to the card, or which event came. Null for the request of any other turn.
 */
export function pantryTurnNotice(requestId: string): string | null {
  const outcome = approvalFollowUpOutcome(requestId);
  if (outcome !== null) return NOTICE[outcome];
  const kind = eventWakeKind(requestId);
  return kind === null ? null : WAKE_NOTICE[kind];
}

/**
 * Tell the agent of a Portal chat what happened to the approval card of a
 * change that it proposed there. Only a chat at rest takes the turn.
 */
export function startConversationApprovalFollowUp(
  env: Env,
  placement: OrganisationExecutionScope,
  followUp: ApprovalFollowUp,
): Promise<"started" | "none"> {
  return startPantryTurn(env, placement, {
    ...followUp,
    turnKey: followUp.followUpId,
    requestId: approvalFollowUpRequestId(followUp),
    afterRunningTurn: false,
  });
}

/**
 * Tell the agent of a Portal chat that an event happened which the chat
 * watches (FND-12). The agent of a chat that works does not know of the event,
 * so the turn comes after the turn that runs.
 */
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

/** The messages that a chat holds for later turns, as its composer limits them. */
const MAX_QUEUED_INPUTS = 8;

/**
 * Starts one turn that Pantry writes. The chat of the turn that asked gets one
 * queued input for the person who asked, under that person's sign-in, and runs
 * it at once. A chat that waits for the person after a failed turn or for a
 * permission gets no turn, so that no turn waits behind a state that the person
 * must end first. A sign-in that ended, or a person who may no longer run this
 * chat, gets none, so the chat does not show a failed turn that nobody asked
 * for. `none` then, and when the turn that asked was no Portal chat turn or its
 * chat is gone.
 */
async function startPantryTurn(
  env: Env,
  placement: OrganisationExecutionScope,
  input: Readonly<{
    /** 32 hexadecimal digits: one key gives one turn. */
    turnKey: string;
    requestId: string;
    text: string;
    sessionId: string;
    turnId: string;
    /** True: a chat that works takes the turn next. False: it takes none. */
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
  // A save meets another writer of the chat at most a few times.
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
      // An operator runs a private chat only with the Register page on the
      // message, and this input carries no page.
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

/** One key gives one turn, whatever outcome a repeated call names. */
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
