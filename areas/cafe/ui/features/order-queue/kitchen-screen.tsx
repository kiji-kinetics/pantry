import React from "react";
import type { OrderQueueEntry } from "@kiji-kinetics/control-api";
import { cancelDialog, syncDialog } from "@kiji-kinetics/ui/dialog";
import { Button, ViewSwitch } from "@kiji-kinetics/ui/index";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { CAFE_MESSAGES } from "../cafe-messages";
import { useArrivals, useTapGuard } from "./kitchen-arrivals";
import { useKitchenDevice } from "./kitchen-device";
import { useKitchenMoves } from "./kitchen-moves";
import { LATE_AFTER, useLateAfter } from "./late-after";
import {
  ORDER_QUEUE_MESSAGES,
  type OrderQueueMessages,
} from "./order-queue-messages";
import { OrderTicket, ticketLabel } from "./order-ticket";
import { clockTime, orderTime, type OrderTime } from "./order-times";
import type { OrderQueue } from "./use-order-queue";
import "./kitchen-screen.css";

/**
 * The full screen of the order queue (Plan 97): the tickets for a tablet where
 * staff make the orders. The oldest order is at the top left, and each ticket
 * has one button. It is a modal dialog over the page, so that nothing behind it
 * takes a tap or the focus. It shows the orders at once: the tap that opened
 * it lets the browser give the full screen and the sound.
 */
export function KitchenScreen(
  props: Readonly<{ queue: OrderQueue; close: () => void }>,
): React.ReactNode {
  const { queue, close } = props;
  const dialog = React.useRef<HTMLDialogElement>(null);
  const screen = React.useRef<HTMLDivElement>(null);
  const late = useLateAfter();
  const device = useKitchenDevice();
  const moves = useKitchenMoves(queue);
  const entries = queue.read.kind === "ready" ? queue.read.value : null;
  const arrivals = useArrivals(entries, device.chime);
  const messages = useMessages(ORDER_QUEUE_MESSAGES);

  React.useEffect(() => {
    syncDialog(dialog, true);
    return () => syncDialog(dialog, false);
  }, []);

  // A browser gives no full screen to a dialog, so the screen inside takes it.
  const { start } = device;
  React.useEffect(() => start(screen.current), [start]);

  // The screen sounds for a new order, also behind another tab.
  const { listenWhileHidden } = queue;
  React.useEffect(() => {
    listenWhileHidden(true);
    return () => listenWhileHidden(false);
  }, [listenWhileHidden]);

  const leave = (): void => {
    moves.send();
    close();
  };
  return (
    <dialog
      ref={dialog}
      className="kitchen-dialog"
      aria-label={messages.kitchenScreen}
      onCancel={cancelDialog.bind(null, leave)}
      onPointerDown={device.touched}
    >
      <div ref={screen} className="kitchen-screen">
        <Orders
          queue={queue}
          moves={moves}
          arrivals={arrivals}
          late={late}
          leave={leave}
        />
      </div>
    </dialog>
  );
}

function Orders(
  props: Readonly<{
    queue: OrderQueue;
    moves: ReturnType<typeof useKitchenMoves>;
    arrivals: ReturnType<typeof useArrivals>;
    late: ReturnType<typeof useLateAfter>;
    leave: () => void;
  }>,
): React.ReactNode {
  const { queue, moves, arrivals } = props;
  const entries = queue.read.kind === "ready" ? queue.read.value : [];
  const open = entries.filter((entry) => !moves.hides(entry));
  const making = open.filter((entry) => entry.stage === "preparing");
  const ready = open.filter((entry) => entry.stage === "ready");
  const canTap = useTapGuard(useStableIds(making));
  const canHandOver = useTapGuard(useStableIds(ready));
  const lost = queue.lostSince !== null;
  const { held } = moves;
  const messages = useMessages(ORDER_QUEUE_MESSAGES);
  const words = messages.kitchen;
  const common = useMessages(COMMON_MESSAGES);
  const cafe = useMessages(CAFE_MESSAGES);
  return (
    <>
      <header className="kitchen-header">
        <h1>{words.orders}</h1>
        <HeaderStatus queue={queue} count={making.length} />
        <span className="kitchen-late">
          {messages.lateAfter}
          <ViewSwitch
            label={words.lateAfter}
            value={props.late.choice}
            views={LATE_AFTER.map((view) => ({
              view,
              name: messages.time.minutes(Number(view)),
            }))}
            onChange={props.late.choose}
          />
        </span>
        <Button onClick={props.leave}>{words.exit}</Button>
      </header>
      {moves.refusal === null ? null : (
        <p className="kitchen-alert" role="alert">
          <span>
            <strong>{moves.refusal.code}</strong> {moves.refusal.message}
          </span>
          <Button onClick={moves.dismiss}>{common.close}</Button>
        </p>
      )}
      {making.length === 0 ? (
        <p className="kitchen-empty">{emptyText(queue, messages)}</p>
      ) : (
        <ul className="kitchen-tickets" aria-label={words.toMakeList}>
          {making.map((entry) => (
            <Ticket
              key={entry.fulfillmentId}
              entry={entry}
              time={orderTime(entry, queue.now, props.late.ms)}
              isNew={arrivals.isNew(entry, queue.now)}
              disabled={lost}
              touch={() => arrivals.touch(entry)}
              ready={() => {
                if (canTap()) moves.hold({ entry, action: "ready" });
              }}
            />
          ))}
        </ul>
      )}
      <footer className="kitchen-footer">
        {ready.length === 0 ? null : (
          <section
            className="kitchen-ready"
            aria-label={messages.readyToCollect}
          >
            <span>{cafe.handOver}</span>
            <div>
              {ready.map((entry) => (
                <Button
                  key={entry.fulfillmentId}
                  disabled={lost}
                  aria-label={words.handOverCode(entry.code)}
                  onClick={() => {
                    if (canHandOver())
                      moves.hold({ entry, action: "hand_over" });
                  }}
                >
                  {entry.code}
                </Button>
              ))}
            </div>
          </section>
        )}
        <div className="kitchen-toast-place" role="status">
          {held === null ? null : (
            <div className="kitchen-toast">
              <span>
                {held.action === "ready"
                  ? words.isReady(held.entry.code)
                  : words.handedOver(held.entry.code)}
              </span>
              <Button onClick={moves.undo}>{words.undo}</Button>
            </div>
          )}
        </div>
      </footer>
    </>
  );
}

function HeaderStatus(
  props: Readonly<{ queue: OrderQueue; count: number }>,
): React.ReactNode {
  const { lostSince } = props.queue;
  const messages = useMessages(ORDER_QUEUE_MESSAGES);
  if (lostSince !== null)
    return (
      <p className="kitchen-lost" role="alert">
        {messages.noConnectionSince(clockTime(lostSince))}
      </p>
    );
  return (
    <span className="kitchen-count">
      {props.count === 0 ? "" : messages.kitchen.toMake(props.count)}
    </span>
  );
}

function emptyText(queue: OrderQueue, messages: OrderQueueMessages): string {
  switch (queue.read.kind) {
    case "loading":
      return messages.readingOrders;
    case "failed":
      return messages.ordersUnreadScreen;
    case "ready":
      return messages.kitchen.noOpenOrders;
    default:
      return queue.read satisfies never;
  }
}

/** The IDs of the orders; the same array while the orders are the same. */
function useStableIds(entries: readonly OrderQueueEntry[]): readonly string[] {
  const key = entries.map((entry) => entry.fulfillmentId).join(" ");
  return React.useMemo(() => (key === "" ? [] : key.split(" ")), [key]);
}

/** A ticket takes at most this many rows; a longer one then scrolls. */
const MOST_ROWS = 4;

function Ticket(
  props: Readonly<{
    entry: OrderQueueEntry;
    time: OrderTime;
    isNew: boolean;
    disabled: boolean;
    touch: () => void;
    ready: () => void;
  }>,
): React.ReactNode {
  const { entry, time } = props;
  const ticket = React.useRef<HTMLLIElement>(null);
  const [rows, setRows] = React.useState(1);
  // A ticket takes the rows that its lines need, also after the tablet turns.
  React.useLayoutEffect(() => {
    const element = ticket.current;
    if (element === null) return undefined;
    const fit = (): void => setRows((current) => rowsNeeded(element, current));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(element);
    return () => watch.disconnect();
  }, [entry.lines]);
  const words = useMessages(ORDER_QUEUE_MESSAGES).kitchen;
  const cafe = useMessages(CAFE_MESSAGES);
  return (
    <OrderTicket
      ref={ticket}
      entry={entry}
      time={time}
      label={ticketLabel(words, time, props.isNew, entry.pickupChosen)}
      isNew={props.isNew}
      thumb="row"
      style={{ gridRow: `span ${rows}` }}
      onPointerDown={props.touch}
    >
      <Button
        variant="primary"
        disabled={props.disabled}
        aria-label={words.readyCode(entry.code)}
        onClick={props.ready}
      >
        {cafe.ready}
      </Button>
    </OrderTicket>
  );
}

/** The rows that a ticket needs, measured while it takes `rows` rows. */
function rowsNeeded(ticket: HTMLElement, rows: number): number {
  const list = ticket.querySelector(".order-ticket-lines");
  const grid = ticket.parentElement;
  const last = list?.lastElementChild;
  if (list === null || grid === null || last == null) return 1;
  const top = list.getBoundingClientRect().top - list.scrollTop;
  const lines = last.getBoundingClientRect().bottom - top;
  const gap = Number.parseFloat(getComputedStyle(grid).rowGap) || 0;
  const row = (ticket.offsetHeight - (rows - 1) * gap) / rows;
  const needed = ticket.offsetHeight - list.clientHeight + lines;
  // A pixel of rounding does not take a whole row.
  const count = Math.ceil((needed - 1 + gap) / (row + gap));
  return Math.min(MOST_ROWS, Math.max(1, count));
}
