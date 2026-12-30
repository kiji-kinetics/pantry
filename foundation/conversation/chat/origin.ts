import {
  chatOriginFromObservation,
  parseChatOrigin,
  type ChatOrigin,
} from "@kiji-kinetics/control-api";
import type { ChatTimelineEvent } from "./timeline";
import type { Variant } from "@kiji-kinetics/type-utils";

export function chatOrigin(
  stored: unknown,
  timeline: readonly ChatTimelineEvent[],
): ChatOrigin | undefined {
  return (
    (stored === undefined ? null : parseChatOrigin(stored)) ??
    timelineOrigin(timeline)
  );
}

function timelineOrigin(
  timeline: readonly ChatTimelineEvent[],
): ChatOrigin | undefined {
  const first = timeline.find(isUserEvent);
  if (first === undefined) return undefined;
  for (const part of first.parts)
    if (part.kind === "surface_observation")
      return chatOriginFromObservation(part.observation, first.createdAt);
  return undefined;
}

function isUserEvent(
  event: ChatTimelineEvent,
): event is Variant<ChatTimelineEvent, "user"> {
  return event.kind === "user";
}

export function chatOriginField(
  origin: ChatOrigin | undefined,
): Readonly<{ origin?: ChatOrigin }> {
  return origin === undefined ? {} : { origin };
}

export function conversationOrigin(
  conversation: Readonly<{
    origin?: ChatOrigin;
    timeline: readonly ChatTimelineEvent[];
  }>,
): ChatOrigin | null {
  return chatOrigin(conversation.origin, conversation.timeline) ?? null;
}
