import {
  WATCH_EVENT_KINDS,
  type EventWake,
  type WatchEventKind,
} from "@kiji-kinetics/operations/event-watch";
import { approvalFollowUpOutcome } from "./approval-follow-up";

/**
 * The request of a turn that an event watch starts in a Portal chat (FND-12),
 * for example `wake_payment_declined_<32 hexadecimal digits>`.
 */
export function eventWakeRequestId({
  kind,
  wakeId,
}: Pick<EventWake, "kind" | "wakeId">): string {
  return `${requestPrefix(kind)}${wakeId}`;
}

function requestPrefix(kind: WatchEventKind): string {
  return `wake_${kind.replaceAll(".", "_")}_`;
}

/** The event that a wake reports; null for any other request. */
export function eventWakeKind(requestId: string): WatchEventKind | null {
  return (
    WATCH_EVENT_KINDS.find((kind) => {
      const prefix = requestPrefix(kind);
      return (
        requestId.startsWith(prefix) &&
        /^[0-9a-f]{32}$/u.test(requestId.slice(prefix.length))
      );
    }) ?? null
  );
}

/**
 * True for the request of a turn that Pantry starts for the person: the end of
 * an approval card, or an event that the chat watches. The chat refuses a
 * message of a person that carries one.
 */
export function isPantryTurnRequest(requestId: string): boolean {
  return (
    approvalFollowUpOutcome(requestId) !== null ||
    eventWakeKind(requestId) !== null
  );
}
