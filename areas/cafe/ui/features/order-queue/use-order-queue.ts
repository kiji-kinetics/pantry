import React from "react";
import type {
  OrderQueueAction,
  OrderQueueEntry,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import {
  useLatestRead,
  useMutation,
  useNow,
  type Mutation,
} from "@kiji-kinetics/ui/index";
import { useOrderQueueSignals } from "./order-queue-signals";
import { advanceOrder, readOrderQueue } from "./requests";

/** With a signal socket, a read that replaces a lost signal. */
const CALM_READ_MS = 60_000;
/** With no socket, or after a read that failed, the page polls. */
const POLL_MS = 5_000;
/** Nothing answered for this long: the orders on screen can be old. */
const LOST_AFTER_MS = 12_000;

export type OrderQueue = Readonly<{
  read: ReturnType<typeof useLatestRead<readonly OrderQueueEntry[]>>["read"];
  /** One move for each order at a time; the key is the fulfillment ID. */
  advance: Mutation<string, OrderQueueAction, unknown>;
  now: number;
  /** When the last answer came, if the page no longer gets answers; else null. */
  lostSince: number | null;
  /** How the sold-out items of the page are read. */
  soldOut: Readonly<{ everyMs: number | undefined; reloadOn: number }>;
  /** Keeps the orders current while the page is hidden, for the sound. */
  listenWhileHidden: (listen: boolean) => void;
}>;

/**
 * The shop's open orders and their moves, for the list and for the kitchen
 * screen. The page reads the queue when a signal says that it changed, so a new
 * order appears with no reload and a second tablet sees what the first one did.
 * After a move it is read again, and a read that started before the move can no
 * longer show the old stage. A hidden page reads nothing and keeps no socket,
 * and it reads at once when it comes back.
 */
export function useOrderQueue(organisationId: string): OrderQueue {
  const visible = useVisible();
  const [whileHidden, listenWhileHidden] = React.useState(false);
  const listening = visible || whileHidden;
  const signals = useOrderQueueSignals(organisationId, listening);
  const readQueue = React.useCallback(
    (signal: AbortSignal) => readOrderQueue(organisationId, signal),
    [organisationId],
  );
  // A read that failed is tried again soon, also while the socket is up.
  const [failed, setFailed] = React.useState(false);
  const calm = signals.live && !failed;
  const { read, reload } = useLatestRead(readQueue, {
    everyMs: !listening ? undefined : calm ? CALM_READ_MS : POLL_MS,
    reloadOn: signals.orders,
  });
  const readFailed =
    read.kind === "failed" || (read.kind === "ready" && read.stale);
  if (failed !== readFailed) setFailed(readFailed);
  const advance = useMutation(
    (action: OrderQueueAction, idempotencyKey: string, fulfillmentId: string) =>
      advanceOrder(organisationId, fulfillmentId, action, idempotencyKey),
    reload,
  );
  const shownOnce = React.useRef(false);
  React.useEffect(() => {
    if (!listening) return;
    if (shownOnce.current) void reload();
    shownOnce.current = true;
  }, [listening, reload]);
  const now = useNow(1_000);
  // While reads fail, a pong does not show that the orders are current.
  const answeredAt =
    read.kind !== "ready"
      ? null
      : read.stale
        ? read.readAt
        : Math.max(read.readAt, signals.answeredAt.current);
  return {
    read,
    advance,
    now,
    lostSince:
      answeredAt !== null && now - answeredAt > LOST_AFTER_MS
        ? answeredAt
        : null,
    soldOut: {
      everyMs: !listening ? undefined : signals.live ? CALM_READ_MS : POLL_MS,
      reloadOn: signals.soldOut,
    },
    listenWhileHidden,
  };
}

function useVisible(): boolean {
  return React.useSyncExternalStore(onVisibility, () => !document.hidden);
}

function onVisibility(changed: () => void): () => void {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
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
