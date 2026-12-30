import { CHAT_TEXTS } from "@kiji-kinetics/control-api/texts/chat";
import {
  machineTransition,
  type MachineTransitionResult,
} from "@kiji-kinetics/std/state-machine";
import {
  conversationTimeline,
  normalizeConversationTimeline,
  type Conversation,
  type ConversationWork,
} from "./conversation";
import {
  CONVERSATION_WORK_MACHINE,
  PERMISSION_WAIT_MS,
} from "./conversation-work.machine";

type WorkMachine = typeof CONVERSATION_WORK_MACHINE;

type ConversationTransitionFacts = Readonly<{
  now: number;
  modelRouteAvailable: boolean;
}>;

export function conversationTransition(
  work: ConversationWork,
  event: "expire_permission" | "block",
  facts: ConversationTransitionFacts,
): MachineTransitionResult<WorkMachine, "expire_permission" | "block"> {
  return event === "expire_permission"
    ? machineTransition(CONVERSATION_WORK_MACHINE, work.kind, event, {
        wait_expired: () =>
          work.kind === "awaiting_permission" &&
          facts.now >= work.permission.requestedAt + PERMISSION_WAIT_MS,
      })
    : machineTransition(CONVERSATION_WORK_MACHINE, work.kind, event, {
        model_route_unavailable: () => !facts.modelRouteAvailable,
      });
}

export function conversationWorkAtRest(conversation: Conversation): boolean {
  switch (conversation.work.kind) {
    case "ready":
      return conversation.pendingInputs.length === 0;
    case "failed":
    case "awaiting_permission":
      return true;
    case "running":
    case "cancelling":
      return false;
  }
}

export const PERMISSION_EXPIRED_MESSAGE = CHAT_TEXTS.text(
  "The permission request expired after 24 hours. Retry to ask again.",
);

export const MODEL_ROUTE_UNAVAILABLE_MESSAGE =
  "This conversation's AI connection is unavailable. Restore its connection, then retry.";

export function expirePermissionWait(
  conversation: Conversation,
  now: number,
): Conversation {
  const work = conversation.work;
  if (work.kind !== "awaiting_permission") return conversation;
  if (
    !conversationTransition(work, "expire_permission", {
      now,
      modelRouteAvailable: true,
    }).allowed
  )
    return conversation;
  return failConversationWork(
    conversation,
    work.requestId,
    PERMISSION_EXPIRED_MESSAGE,
    work.permission.requestedAt + PERMISSION_WAIT_MS,
  );
}

export function failConversationWork(
  conversation: Conversation,
  requestId: string,
  message: string,
  failedAt: number,
): Conversation {
  const timeline = conversationTimeline(conversation);
  const sequence = (timeline[timeline.length - 1]?.sequence ?? 0) + 1;
  return normalizeConversationTimeline({
    ...conversation,
    work: { kind: "failed", requestId, error: message, recovery: null },
    timeline: [
      ...timeline,
      {
        kind: "run_failed",
        eventId: `failure_${requestId}_${sequence}`,
        sequence,
        requestId,
        createdAt: failedAt,
        text: message,
      },
    ],
  });
}
