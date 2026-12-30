import {
  WATCH_EVENT_KINDS,
  type EventWake,
  type WatchEventKind,
} from "@kiji-kinetics/operations/event-watch";
import { approvalFollowUpOutcome } from "./approval-follow-up";

export function eventWakeRequestId({
  kind,
  wakeId,
}: Pick<EventWake, "kind" | "wakeId">): string {
  return `${requestPrefix(kind)}${wakeId}`;
}

function requestPrefix(kind: WatchEventKind): string {
  return `wake_${kind.replaceAll(".", "_")}_`;
}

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

export function isPantryTurnRequest(requestId: string): boolean {
  return (
    approvalFollowUpOutcome(requestId) !== null ||
    eventWakeKind(requestId) !== null
  );
}
