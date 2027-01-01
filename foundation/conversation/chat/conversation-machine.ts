import { CHAT_TEXTS } from "@kiji-kinetics/control-api/texts/chat";
import { assertNever } from "@kiji-kinetics/std";
import {
  machineTransition,
  type MachineTransitionResult,
} from "@kiji-kinetics/std/state-machine";
import {
  conversationTimeline,
  normalizeConversationTimeline,
  type Conversation,
  type ConversationStream,
  type ConversationWork,
} from "./conversation";
import { nextTimelineSequence } from "./timeline";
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
  return stoppedConversation(conversation, {
    kind: "run_failed",
    eventId: null,
    requestId,
    text: message,
    stoppedAt: failedAt,
    work: { kind: "failed", requestId, error: message, recovery: null },
  });
}

export function stoppedConversation(
  conversation: Conversation,
  stop: Readonly<{
    kind: "run_failed" | "run_cancelled";
    eventId: string | null;
    requestId: string;
    text: string;
    stoppedAt: number;
    work: ConversationWork;
  }>,
): Conversation {
  const timeline = conversationTimeline(conversation);
  const sequence = nextTimelineSequence(timeline);
  return normalizeConversationTimeline({
    ...conversation,
    work: stop.work,
    timeline: [
      ...timeline,
      {
        kind: stop.kind,
        eventId: stop.eventId ?? `failure_${stop.requestId}_${sequence}`,
        sequence,
        requestId: stop.requestId,
        createdAt: stop.stoppedAt,
        text: stop.text,
        sessionId: streamOfWork(conversation.work)?.sessionId ?? null,
      },
    ],
  });
}

export function streamOfWork(
  work: ConversationWork,
): ConversationStream | null {
  switch (work.kind) {
    case "running":
    case "cancelling":
    case "awaiting_permission":
      return work.stream;
    case "failed":
      return work.recovery?.stream ?? null;
    case "ready":
      return null;
    default:
      return assertNever(work);
  }
}
