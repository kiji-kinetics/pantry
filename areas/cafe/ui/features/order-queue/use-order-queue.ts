import React from "react";
import type {
  OrderQueueAction,
  OrderQueueEntry,
} from "@purin-labs/control-api";
import { isRecord } from "@purin-labs/std";
import { ControlApiError } from "@purin-labs/control/portal/control-client";
import {
  useLatestRead,
  useMutation,
  useNow,
  type Mutation,
} from "@purin-labs/ui/index";
import { advanceOrder, readOrderQueue } from "./requests";

/** How often the page reads the open orders. */
export const ORDER_QUEUE_POLL = { everyMs: 5_000 } as const;

/** Two reads did not answer: the orders on screen can be old. */
const LOST_AFTER_MS = 12_000;

export type OrderQueue = Readonly<{
  read: ReturnType<typeof useLatestRead<readonly OrderQueueEntry[]>>["read"];
  /** One move for each order at a time; the key is the fulfillment ID. */
  advance: Mutation<string, OrderQueueAction, unknown>;
  now: number;
  /** When the last answer came, if the page no longer gets answers; else null. */
  lostSince: number | null;
}>;

/**
 * The shop's open orders and their moves, for the list and for the kitchen
 * screen. The queue is read again every few seconds, so that a new order
 * appears with no reload and a second tablet sees what the first one did.
 * After a move it is read again, and a poll that started before the move can
 * no longer show the old stage. A page that comes back on screen reads at once,
 * because a browser slows the timers of a hidden page.
 */
export function useOrderQueue(organisationId: string): OrderQueue {
  const readQueue = React.useCallback(
    (signal: AbortSignal) => readOrderQueue(organisationId, signal),
    [organisationId],
  );
  const { read, reload } = useLatestRead(readQueue, ORDER_QUEUE_POLL);
  const advance = useMutation(
    (action: OrderQueueAction, idempotencyKey: string, fulfillmentId: string) =>
      advanceOrder(organisationId, fulfillmentId, action, idempotencyKey),
    reload,
  );
  React.useEffect(() => {
    const shown = (): void => {
      if (!document.hidden) void reload();
    };
    document.addEventListener("visibilitychange", shown);
    return () => document.removeEventListener("visibilitychange", shown);
  }, [reload]);
  const now = useNow(1_000);
  const lostSince =
    read.kind === "ready" && now - read.readAt > LOST_AFTER_MS
      ? read.readAt
      : null;
  return { read, advance, now, lostSince };
}

/** Why an order did not move, in the words of the page. */
export function moveRefusal(error: unknown): string {
  const code =
    error instanceof ControlApiError && isRecord(error.details)
      ? error.details.error
      : null;
  switch (code) {
    case "order_queue_changed":
      return "Another screen moved this order. Its new state shows now.";
    case "order_queue_payment_missing":
      return "This order has no card payment on record. Check its payment in Orders.";
    case "order_queue_busy":
      return "The shop is busy. Try again.";
    case "order_queue_refused":
      return error instanceof ControlApiError &&
        isRecord(error.details) &&
        error.details.field === "pickupCompletion.lotAvailability"
        ? "This order's stock has expired. Receive fresh stock, or cancel the order in Orders."
        : "The shop refused this step. Check the stock for this order and its balance in Orders.";
    default:
      return error instanceof ControlApiError
        ? error.message
        : "This order did not move. Try again.";
  }
}
