import { CHAT_TEXTS } from "@kiji-kinetics/control-api/texts/chat";
import {
  approvalFollowUpOutcome,
  approvalFollowUpRequestId,
  type ApprovalFollowUp,
  type ApprovalOutcome,
} from "@kiji-kinetics/conversation/actors/case/approval-follow-up";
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

/**
 * The line that a chat shows in place of the input of a follow-up turn. The
 * person did not write that input, so the chat shows what happened to the
 * card. Null for the request of any other turn.
 */
export function approvalFollowUpNotice(requestId: string): string | null {
  const outcome = approvalFollowUpOutcome(requestId);
  return outcome === null ? null : NOTICE[outcome];
}

/**
 * Tell the agent of a Portal chat what happened to the approval card of a
 * change that it proposed there. The chat of the proposing turn gets one
 * queued input for the person who asked, under that person's sign-in, and
 * runs it at once. Only a chat at rest takes it: a chat that works, or that
 * waits for the person after a failed turn or for a permission, gets no
 * turn, so that no turn waits behind a state that the person must end
 * first. A sign-in that ended, or a person who may no longer run this chat,
 * gets none, so the chat does not show a failed turn that nobody asked for.
 * `none` then, and when the proposing turn was no Portal chat turn or its
 * chat is gone.
 */
export async function startConversationApprovalFollowUp(
  env: Env,
  placement: OrganisationExecutionScope,
  followUp: ApprovalFollowUp,
): Promise<"started" | "none"> {
  const turn = await readTurnConversation(
    placement.database,
    placement.organisationId,
    followUp.sessionId,
    followUp.turnId,
  );
  if (turn === null) return "none";
  const scope = {
    organisationId: placement.organisationId,
    userId: turn.userId,
  };
  const requestId = approvalFollowUpRequestId(followUp);
  // A save meets another writer of the chat at most a few times.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const stored = await readConversation(
      placement.database,
      scope,
      turn.conversationId,
    );
    if (stored === null) return "none";
    if (!holdsFollowUp(stored.conversation, followUp.followUpId)) {
      if (stored.conversation.work.kind !== "ready") return "none";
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
          parts: [{ kind: "text", text: followUp.text }],
          acceptedAt: Date.now(),
        }),
        stored.revision,
      );
      if (saved.kind === "conflict") continue;
      if (saved.kind !== "saved")
        throw new Error(`approval_follow_up_${saved.kind}`);
    }
    await scheduleConversationExecution(env, {
      placement,
      scope,
      controlSessionId: turn.controlSessionId,
      conversation: stored.conversation,
    });
    return "started";
  }
  throw new Error("approval_follow_up_conflict");
}

/** One card gives one turn, whatever outcome a repeated call names. */
function holdsFollowUp(
  conversation: Conversation,
  followUpId: string,
): boolean {
  const suffix = `_${followUpId}`;
  const isFollowUp = (requestId: string) =>
    requestId.endsWith(suffix) && approvalFollowUpOutcome(requestId) !== null;
  return (
    conversation.completedRequests.some(isFollowUp) ||
    conversation.pendingInputs.some((input) => isFollowUp(input.requestId)) ||
    conversation.timeline.some((event) => isFollowUp(event.requestId))
  );
}
