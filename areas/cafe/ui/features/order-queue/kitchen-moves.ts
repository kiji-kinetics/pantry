import React from "react";
import type { OrderQueueEntry } from "@kiji-kinetics/control-api";
import { orderQueueMessages } from "./order-queue-messages";
import { moveRefusal, type OrderQueue } from "./use-order-queue";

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
  send: () => void;
  dismiss: () => void;
  hides: (entry: OrderQueueEntry) => boolean;
}>;

const UNDO_MS = 5_000;

export function useKitchenMoves(queue: OrderQueue): KitchenMoves {
  const { advance } = queue;
  const [held, setHeld] = React.useState<HeldMove | null>(null);
  const [refusal, setRefusal] = React.useState<Refusal | null>(null);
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
