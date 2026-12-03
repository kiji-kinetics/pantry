import React from "react";
import type { OrderQueueEntry } from "@kiji-kinetics/control-api";
import { orderQueueMessages } from "./order-queue-messages";
import { moveRefusal, type OrderQueue } from "./use-order-queue";

/** A move that a person made and can still undo. Nothing is sent yet. */
type HeldMove = Readonly<{
  entry: OrderQueueEntry;
  action: "ready" | "hand_over";
}>;

type Refusal = Readonly<{ code: string; message: string }>;

type KitchenMoves = Readonly<{
  held: HeldMove | null;
  refusal: Refusal | null;
  hold: (move: HeldMove) => void;
  undo: () => void;
  /** Sends the held move now, for a person who leaves the orders. */
  send: () => void;
  dismiss: () => void;
  /** A held move, or one that Pantry saves, takes its order off the screen. */
  hides: (entry: OrderQueueEntry) => boolean;
}>;

/** Commerce has no move back from ready, so a move waits before it is sent. */
const UNDO_MS = 5_000;

/**
 * The moves of the kitchen screen. A move is held for `UNDO_MS`, and the next
 * move sends the one before it. When the screen closes, a held move is
 * dropped: its order is still in the queue. A move that cannot be sent is
 * dropped too, because a move that arrives late can be wrong.
 */
export function useKitchenMoves(queue: OrderQueue): KitchenMoves {
  const { advance } = queue;
  const [held, setHeld] = React.useState<HeldMove | null>(null);
  const [refusal, setRefusal] = React.useState<Refusal | null>(null);
  // Read at once: two taps and a timer can come before the next render.
  const waiting = React.useRef<{ move: HeldMove; timer: number } | null>(null);
  const lost = React.useRef(false);
  lost.current = queue.lostSince !== null;

  const take = React.useCallback((): HeldMove | null => {
    const current = waiting.current;
    if (current === null) return null;
    window.clearTimeout(current.timer);
    waiting.current = null;
    setHeld(null);
    return current.move;
  }, []);

  const { run } = advance;
  const send = React.useCallback((): void => {
    const move = take();
    if (move === null) return;
    const { code, fulfillmentId } = move.entry;
    if (lost.current) {
      setRefusal({
        code,
        message: orderQueueMessages().refusal.noConnection,
      });
      return;
    }
    void run(fulfillmentId, move.action).then((outcome) => {
      if (outcome.kind === "failed")
        setRefusal({ code, message: moveRefusal(outcome.error) });
    });
  }, [run, take]);

  const hold = React.useCallback(
    (move: HeldMove): void => {
      setRefusal(null);
      send();
      waiting.current = { move, timer: window.setTimeout(send, UNDO_MS) };
      setHeld(move);
    },
    [send],
  );

  React.useEffect(() => () => void take(), [take]);

  const heldId = held?.entry.fulfillmentId;
  return {
    held,
    refusal,
    hold,
    undo: take,
    send,
    dismiss: () => setRefusal(null),
    hides: (entry) =>
      entry.fulfillmentId === heldId ||
      advance.state(entry.fulfillmentId).kind === "running",
  };
}
