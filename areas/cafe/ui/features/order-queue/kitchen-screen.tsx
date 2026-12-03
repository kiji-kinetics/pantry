import React from "react";
import type { OrderQueueEntry } from "@kiji-kinetics/control-api";
import { cancelDialog, syncDialog } from "@kiji-kinetics/ui/dialog";
import { Button, ProductThumb, ViewSwitch } from "@kiji-kinetics/ui/index";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { CAFE_MESSAGES } from "../cafe-messages";
import { useArrivals, useTapGuard } from "./kitchen-arrivals";
import { useKitchenDevice } from "./kitchen-device";
import { useKitchenMoves } from "./kitchen-moves";
import {
  ORDER_QUEUE_MESSAGES,
  type OrderQueueMessages,
} from "./order-queue-messages";
import { clockTime, orderTime } from "./order-times";
import type { OrderQueue } from "./use-order-queue";
import "./kitchen-screen.css";

/**
 * The kitchen screen (Plan 97): the order queue as tickets, for a tablet where
 * staff make the orders. The oldest order is at the top left, and each ticket
 * has one button. It is a modal dialog over the page, so that nothing behind it
 * takes a tap or the focus.
 */
export function KitchenScreen(
  props: Readonly<{ queue: OrderQueue; close: () => void }>,
): React.ReactNode {
  const { queue, close } = props;
  const dialog = React.useRef<HTMLDialogElement>(null);
  const screen = React.useRef<HTMLDivElement>(null);
  const [started, setStarted] = React.useState(false);
  const [lateAfter, setLateAfter] = React.useState(readLateAfter);
  const device = useKitchenDevice();
  const moves = useKitchenMoves(queue);
  const entries = queue.read.kind === "ready" ? queue.read.value : null;
  const arrivals = useArrivals(entries, device.chime);
  const messages = useMessages(ORDER_QUEUE_MESSAGES);

  React.useEffect(() => {
    syncDialog(dialog, true);
    return () => syncDialog(dialog, false);
  }, []);

  // A started screen sounds for a new order, also behind another tab.
  const { listenWhileHidden } = queue;
  React.useEffect(() => {
    listenWhileHidden(started);
    return () => listenWhileHidden(false);
  }, [listenWhileHidden, started]);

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
        {started ? (
          <Orders
            queue={queue}
            moves={moves}
            arrivals={arrivals}
            lateAfterMs={Number(lateAfter) * 60_000}
            setUp={() => {
              moves.send();
              setStarted(false);
            }}
          />
        ) : (
          <Start
            lateAfter={lateAfter}
            chooseLate={(choice) => {
              setLateAfter(choice);
              writeLateAfter(choice);
            }}
            start={() => {
              device.start(screen.current);
              setStarted(true);
            }}
            leave={leave}
          />
        )}
      </div>
    </dialog>
  );
}

const LATE_AFTER = ["5", "8", "12"] as const;
type LateAfter = (typeof LATE_AFTER)[number];

/** The choice stays on this tablet: two screens of a shop can differ. */
const LATE_AFTER_KEY = "pantry:kitchen-late-after";

function readLateAfter(): LateAfter {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(LATE_AFTER_KEY);
  } catch {
    // A browser that blocks storage keeps the default.
  }
  return LATE_AFTER.find((choice) => choice === stored) ?? "8";
}

function writeLateAfter(choice: LateAfter): void {
  try {
    window.localStorage.setItem(LATE_AFTER_KEY, choice);
  } catch {
    // The choice then holds until the page closes.
  }
}

function Start(
  props: Readonly<{
    lateAfter: LateAfter;
    chooseLate: (choice: LateAfter) => void;
    start: () => void;
    leave: () => void;
  }>,
): React.ReactNode {
  const messages = useMessages(ORDER_QUEUE_MESSAGES);
  const words = messages.kitchen;
  return (
    <section className="kitchen-start" aria-label={words.startThisScreen}>
      <h1>{words.orders}</h1>
      <div className="kitchen-choice">
        <span>{words.lateAfter}</span>
        <ViewSwitch
          label={words.lateAfter}
          value={props.lateAfter}
          views={LATE_AFTER.map((view) => ({
            view,
            name: words.minutes(view),
          }))}
          onChange={props.chooseLate}
        />
      </div>
      <Button variant="primary" onClick={props.start}>
        {messages.start}
      </Button>
      <Button variant="link" onClick={props.leave}>
        {words.backToQueue}
      </Button>
    </section>
  );
}

function Orders(
  props: Readonly<{
    queue: OrderQueue;
    moves: ReturnType<typeof useKitchenMoves>;
    arrivals: ReturnType<typeof useArrivals>;
    lateAfterMs: number;
    setUp: () => void;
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
        <Button onClick={props.setUp}>{words.setUp}</Button>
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
              time={orderTime(entry, queue.now, props.lateAfterMs)}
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
    time: Readonly<{ label: string; late: boolean }>;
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
  const label = ticketLabel(words, time, props.isNew, entry.pickupChosen);
  return (
    <li
      ref={ticket}
      className="kitchen-ticket"
      style={{ gridRow: `span ${rows}` }}
      data-code={entry.code}
      data-late={time.late ? "" : undefined}
      data-new={props.isNew ? "" : undefined}
      onPointerDown={props.touch}
    >
      <div className="kitchen-ticket-head">
        <strong>{entry.code}</strong>
        <span>{label}</span>
      </div>
      <ul className="kitchen-lines">
        {entry.lines.map((line, index) => (
          <li key={index}>
            <span>{line.quantity}</span>
            {line.image === null ? null : (
              <ProductThumb
                title={line.title}
                imageUrl={line.image.url}
                size="row"
              />
            )}
            <span>
              {line.title}
              {line.modifiers.length === 0 ? null : (
                <b>{line.modifiers.join(", ")}</b>
              )}
            </span>
          </li>
        ))}
      </ul>
      <Button
        variant="primary"
        disabled={props.disabled}
        aria-label={words.readyCode(entry.code)}
        onClick={props.ready}
      >
        {cafe.ready}
      </Button>
    </li>
  );
}

/** "9 min, late", "New", "4 min". A time that the buyer chose always shows. */
function ticketLabel(
  words: OrderQueueMessages["kitchen"],
  time: Readonly<{ label: string; late: boolean }>,
  isNew: boolean,
  chosen: boolean,
): string {
  if (time.late) return words.late(time.label);
  if (!isNew) return time.label;
  return chosen ? words.newWithTime(time.label) : words.new;
}

/** The rows that a ticket needs, measured while it takes `rows` rows. */
function rowsNeeded(ticket: HTMLElement, rows: number): number {
  const list = ticket.querySelector(".kitchen-lines");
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
