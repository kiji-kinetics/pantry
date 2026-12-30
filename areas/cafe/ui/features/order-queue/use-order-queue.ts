import React from "react";
import type {
  OrderQueueAction,
  OrderQueueEntry,
} from "@kiji-kinetics/control-api";
import {
  useLatestRead,
  useMutation,
  useNow,
  type Mutation,
} from "@kiji-kinetics/ui/index";
import { operationFailure } from "@kiji-kinetics/ui/operation-failure";
import { useOrderQueueSignals } from "./order-queue-signals";
import { orderQueueMessages } from "./order-queue-messages";
import { advanceOrder, readOrderQueue } from "./requests";

const CALM_READ_MS = 60_000;
const POLL_MS = 5_000;
const LOST_AFTER_MS = 12_000;

export type OrderQueue = Readonly<{
  read: ReturnType<typeof useLatestRead<readonly OrderQueueEntry[]>>["read"];
  advance: Mutation<string, OrderQueueAction, void>;
  now: number;
  lostSince: number | null;
  soldOut: Readonly<{ everyMs: number | undefined; reloadOn: number }>;
  listenWhileHidden: (listen: boolean) => void;
}>;

export function useOrderQueue(organisationId: string): OrderQueue {
  const visible = useVisible();
  const [whileHidden, listenWhileHidden] = React.useState(false);
  const listening = visible || whileHidden;
  const signals = useOrderQueueSignals(organisationId, listening);
  const readQueue = React.useCallback(
    (signal: AbortSignal) => readOrderQueue(organisationId, signal),
    [organisationId],
  );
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
      advanceOrder(organisationId, { fulfillmentId, action }, idempotencyKey),
    reload,
  );
  const shownOnce = React.useRef(false);
  React.useEffect(() => {
    if (!listening) return;
    if (shownOnce.current) void reload();
    shownOnce.current = true;
  }, [listening, reload]);
  const now = useNow(1_000);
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

export function moveRefusal(error: unknown): string {
  return operationFailure(error, orderQueueMessages().refusal.notMoved);
}
