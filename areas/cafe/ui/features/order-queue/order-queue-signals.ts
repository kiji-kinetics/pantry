import React from "react";
import { parseOrderQueueSignal } from "@kiji-kinetics/control-api";
import { SignalSocket } from "@kiji-kinetics/collaboration/portal/signal-socket";
import { orderQueueSocketPath } from "./requests";

/** A sale sends several signals: the page reads at most once in this time. */
const SIGNAL_GAP_MS = 1_000;
/** A kitchen must see a lost connection soon. The runtime answers a ping at no cost. */
const PINGS = { everyMs: 4_000, timeoutMs: 9_000 } as const;

export type OrderQueueSignals = Readonly<{
  /** The socket is up, so a change reaches the page. */
  live: boolean;
  /** Counts up when the page must read the orders again. */
  orders: number;
  /** Counts up when the page must read the sold-out items again. */
  soldOut: number;
  /** When the server last sent something on the socket. */
  answeredAt: React.RefObject<number>;
}>;

/**
 * What the Organisation tells an open order queue page. A signal carries no
 * order, so the page reads through its checked routes.
 */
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
    // A page that comes back on screen has not lost its connection.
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
          // A change during the loss sent its signal to no one.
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

/** Runs at once, and one more time for the calls in the gap after it. */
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
