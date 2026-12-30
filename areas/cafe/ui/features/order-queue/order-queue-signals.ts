import React from "react";
import { parseOrderQueueSignal } from "@kiji-kinetics/control-api";
import { SignalSocket } from "@kiji-kinetics/collaboration/portal/signal-socket";
import { orderQueueSocketPath } from "./requests";

const SIGNAL_GAP_MS = 1_000;
const PINGS = { everyMs: 4_000, timeoutMs: 9_000 } as const;

export type OrderQueueSignals = Readonly<{
  live: boolean;
  orders: number;
  soldOut: number;
  answeredAt: React.RefObject<number>;
}>;

export function useOrderQueueSignals(
  organisationId: string,
  listening: boolean,
): OrderQueueSignals {
  const [live, setLive] = React.useState(false);
  const [orders, readOrders] = React.useReducer(countUp, 0);
  const [soldOut, readSoldOut] = React.useReducer(countUp, 0);
  const answeredAt = React.useRef(0);

  React.useEffect(() => {
    if (!listening) return undefined;
    answeredAt.current = Date.now();
    const ordersChanged = gathered(readOrders);
    const soldOutChanged = gathered(readSoldOut);
    const missed = (): void => {
      ordersChanged.call();
      soldOutChanged.call();
    };
    let open = true;
    const socket = new SignalSocket(
      orderQueueSocketPath(organisationId),
      {
        signal: (data) => {
          const change = parseOrderQueueSignal(data);
          if (change === "orders") ordersChanged.call();
          if (change === "sold_out") soldOutChanged.call();
        },
        connected: missed,
        live: (up) => {
          setLive(up);
          if (!up && open) missed();
        },
        answered: () => {
          answeredAt.current = Date.now();
        },
      },
      PINGS,
    );
    return () => {
      open = false;
      socket.dispose();
      ordersChanged.stop();
      soldOutChanged.stop();
    };
  }, [organisationId, listening]);

  return { live, orders, soldOut, answeredAt };
}

function countUp(count: number): number {
  return count + 1;
}

function gathered(
  run: () => void,
): Readonly<{ call: () => void; stop: () => void }> {
  let last = Number.NEGATIVE_INFINITY;
  let timer: number | null = null;
  const now = (): void => {
    timer = null;
    last = performance.now();
    run();
  };
  return {
    call: () => {
      if (timer !== null) return;
      const wait = last + SIGNAL_GAP_MS - performance.now();
      if (wait <= 0) now();
      else timer = window.setTimeout(now, wait);
    },
    stop: () => {
      if (timer !== null) window.clearTimeout(timer);
    },
  };
}
