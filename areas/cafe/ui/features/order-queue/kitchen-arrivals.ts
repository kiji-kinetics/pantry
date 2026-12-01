import React from "react";
import type { OrderQueueEntry } from "@kiji-kinetics/control-api";

/** How long a new order says "New", when no person touches it. */
const NEW_MS = 60_000;

type Arrivals = Readonly<{
  isNew: (entry: OrderQueueEntry, now: number) => boolean;
  touch: (entry: OrderQueueEntry) => void;
}>;

/**
 * Which orders came in while the screen was open. The orders of the first read
 * are not new. `onArrival` runs one time for a read with one new order or
 * more, so that a burst of orders makes one sound.
 */
export function useArrivals(
  entries: readonly OrderQueueEntry[] | null,
  onArrival: () => void,
): Arrivals {
  const seen = React.useRef<ReadonlySet<string> | null>(null);
  const [arrived, setArrived] = React.useState<ReadonlyMap<string, number>>(
    new Map(),
  );

  React.useEffect(() => {
    if (entries === null) return;
    const before = seen.current;
    seen.current = new Set(entries.map((entry) => entry.fulfillmentId));
    if (before === null) return;
    const fresh = entries.filter(
      (entry) =>
        entry.stage === "preparing" && !before.has(entry.fulfillmentId),
    );
    if (fresh.length === 0) return;
    const at = Date.now();
    setArrived((current) => {
      // An order that is over leaves the list here.
      const next = new Map(
        [...current].filter(([, since]) => at - since < NEW_MS),
      );
      for (const entry of fresh) next.set(entry.fulfillmentId, at);
      return next;
    });
    onArrival();
  }, [entries, onArrival]);

  const touch = React.useCallback((entry: OrderQueueEntry): void => {
    setArrived((current) => {
      if (!current.has(entry.fulfillmentId)) return current;
      const next = new Map(current);
      next.delete(entry.fulfillmentId);
      return next;
    });
  }, []);

  return {
    isNew: (entry, now) => {
      const at = arrived.get(entry.fulfillmentId);
      return at !== undefined && now - at < NEW_MS;
    },
    touch,
  };
}

/** A tap that comes sooner than this after the orders moved is not for them. */
const MOVED_GUARD_MS = 400;

/**
 * Answers if a tap can count now. After an order leaves, the others take its
 * place, and a second tap of the same finger would finish the wrong order.
 */
export function useTapGuard(ids: readonly string[]): () => boolean {
  const last = React.useRef<readonly string[]>(ids);
  const movedAt = React.useRef(Number.NEGATIVE_INFINITY);
  React.useLayoutEffect(() => {
    const before = last.current;
    last.current = ids;
    // Orders that only joined at the end moved no other order.
    if (before.some((id, index) => ids[index] !== id))
      movedAt.current = performance.now();
  }, [ids]);
  return React.useCallback(
    () => performance.now() - movedAt.current >= MOVED_GUARD_MS,
    [],
  );
}
