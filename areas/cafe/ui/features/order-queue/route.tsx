import { useSurfacePlace } from "@kiji-kinetics/ui/features/surface-observation";
import React from "react";
import { useLocation, useNavigate } from "react-router";
import type {
  OrderQueueAction,
  OrderQueueEntry,
  SoldOutItem,
} from "@kiji-kinetics/control-api";
import {
  Button,
  ButtonLink,
  ProductThumb,
  Select,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { pageAddress, pageLink } from "@kiji-kinetics/ui/page-address";
import { useMessages } from "@kiji-kinetics/ui/language";
import { CAFE_MESSAGES } from "../cafe-messages";
import { KitchenScreen } from "./kitchen-screen";
import { LATE_AFTER, useLateAfter } from "./late-after";
import { OrderTicket, ticketLabel } from "./order-ticket";
import { clockTime, orderTime, type OrderTime } from "./order-times";
import { ORDER_QUEUE_MESSAGES } from "./order-queue-messages";
import { readSoldOutItems, writeSoldOut } from "./requests";
import { moveRefusal, useOrderQueue, type OrderQueue } from "./use-order-queue";
import "./order-queue.css";

/**
 * The staff order queue (Plan 40B phase 3, Plan 97): the shop's open pickups
 * as tickets, the oldest first. With `?view=kitchen` the same tickets take the
 * whole screen of a tablet, for the persons who make the orders.
 */
export function OrderQueueRoute(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const queue = useOrderQueue(organisationId);
  const location = useLocation();
  const navigate = useNavigate();
  const { pathname, search } = pageAddress(location);
  const list = pageLink(location, pathname);
  const fullScreen = pageLink(location, `${pathname}?view=kitchen`);
  const kitchen = new URLSearchParams(search).get("view") === "kitchen";
  const close = (): void =>
    void navigate(list.to, { state: list.state, replace: true });
  useSurfacePlace({
    page: "order-queue",
    tab: {
      open: kitchen ? "kitchen" : "list",
      show: (tab) =>
        tab === "kitchen"
          ? void navigate(fullScreen.to, { state: fullScreen.state })
          : close(),
    },
  });
  if (kitchen) return <KitchenScreen queue={queue} close={close} />;
  return (
    <div className="order-queue">
      <OpenOrders queue={queue} fullScreen={fullScreen} />
      <SoldOutToday organisationId={organisationId} reads={queue.soldOut} />
    </div>
  );
}

/**
 * The orders to make and the ready orders as tickets, so that the person who
 * hands an order over sees its items. A late ticket has the same mark as on
 * the full screen, from the same choice.
 */
function OpenOrders(
  props: Readonly<{
    queue: OrderQueue;
    fullScreen: ReturnType<typeof pageLink>;
  }>,
): React.ReactNode {
  const { read, advance, now, lostSince } = props.queue;
  const late = useLateAfter();
  const messages = useMessages(ORDER_QUEUE_MESSAGES);
  const entries = read.kind === "ready" ? read.value : [];
  const preparing = entries.filter((entry) => entry.stage === "preparing");
  const ready = entries.filter((entry) => entry.stage === "ready");
  const move = (entry: OrderQueueEntry, action: OrderQueueAction): void =>
    void advance.run(entry.fulfillmentId, action);
  const lateItems = LATE_AFTER.map((value) => ({
    value,
    label: messages.kitchen.minutes(value),
  }));
  return (
    <>
      {lostSince === null ? null : (
        <p className="order-queue-refusal" role="alert">
          {messages.noConnectionSince(clockTime(lostSince))}
        </p>
      )}
      <section aria-label={messages.toPrepare}>
        <div className="order-queue-bar">
          <h2>
            {messages.toPrepare}{" "}
            {read.kind === "ready" ? <span>{preparing.length}</span> : null}
          </h2>
          <span className="order-queue-late">
            {messages.lateAfter}
            <Select.Root
              items={lateItems}
              value={late.choice}
              onValueChange={(value) => {
                const choice = LATE_AFTER.find((item) => item === value);
                if (choice !== undefined) late.choose(choice);
              }}
            >
              <Select.Trigger
                variant="ghost"
                size="sm"
                aria-label={messages.kitchen.lateAfter}
              >
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>
                {lateItems.map((item) => (
                  <Select.Item key={item.value} value={item.value}>
                    {item.label}
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Root>
          </span>
          <ButtonLink to={props.fullScreen.to} state={props.fullScreen.state}>
            {messages.fullScreen}
          </ButtonLink>
        </div>
        {read.kind === "loading" ? (
          <p className="order-queue-note">{messages.readingOrders}</p>
        ) : read.kind === "failed" ? (
          <p className="order-queue-note" role="alert">
            {messages.ordersUnreadPage}
          </p>
        ) : preparing.length === 0 ? (
          <p className="order-queue-note">{messages.noOrderWaits}</p>
        ) : (
          <ul
            className="order-queue-tickets"
            aria-label={messages.kitchen.toMakeList}
          >
            {preparing.map((entry) => (
              <PageTicket
                key={entry.fulfillmentId}
                entry={entry}
                time={orderTime(entry, now, late.ms)}
                state={advance.state(entry.fulfillmentId)}
                move={move}
              />
            ))}
          </ul>
        )}
      </section>
      {read.kind !== "ready" ? null : (
        <section aria-label={messages.readyToCollect}>
          <div className="order-queue-bar">
            <h2>
              {messages.readyToCollect} <span>{ready.length}</span>
            </h2>
          </div>
          {ready.length === 0 ? (
            <p className="order-queue-note">{messages.noOrderReady}</p>
          ) : (
            <ul className="order-queue-tickets" data-stage="ready">
              {ready.map((entry) => (
                <PageTicket
                  key={entry.fulfillmentId}
                  entry={entry}
                  time={orderTime(entry, now, late.ms)}
                  state={advance.state(entry.fulfillmentId)}
                  move={move}
                />
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}

/**
 * Items that staff can mark as sold out, for a drink with no stock count. An
 * item whose counted stock ran out says so. The mark ends at the shop's next midnight, on this device's clock zone.
 */
function SoldOutToday(
  props: Readonly<{
    organisationId: string;
    reads: OrderQueue["soldOut"];
  }>,
): React.ReactNode {
  const { organisationId } = props;
  const messages = useMessages(ORDER_QUEUE_MESSAGES);
  const readItems = React.useCallback(
    (signal: AbortSignal) => readSoldOutItems(organisationId, signal),
    [organisationId],
  );
  const { read, reload } = useLatestRead(readItems, props.reads);
  const change = useMutation(
    (item: SoldOutItem, idempotencyKey: string) =>
      writeSoldOut(organisationId, item, idempotencyKey),
    reload,
  );
  const items = read.kind === "ready" ? read.value : null;
  const failed = items?.find(
    (item) => change.state(item.variantId).kind === "failed",
  );

  if (items === null || items.length === 0) return null;
  return (
    <section
      aria-label={messages.soldOutToday}
      className="order-queue-sold-out"
    >
      <h2>{messages.soldOutToday}</h2>
      <p className="order-queue-note">{messages.markEndsAtMidnight}</p>
      <ul>
        {items.map((item) => (
          <li
            key={item.variantId}
            className="order-queue-sold-out-row"
            data-sold-out={item.soldOutUntil === null ? undefined : "true"}
          >
            <span className="order-queue-sold-out-name">
              {item.image == null ? null : (
                <ProductThumb title={item.title} imageUrl={item.image.url} />
              )}
              {item.title}
            </span>
            {item.outOfStock ? (
              <small className="order-queue-out-of-stock">
                {messages.noneInStock}
              </small>
            ) : null}
            <Button
              disabled={change.state(item.variantId).kind === "running"}
              onClick={() => void change.run(item.variantId, item)}
            >
              {item.soldOutUntil === null
                ? messages.markSoldOut
                : messages.backOnSale}
            </Button>
          </li>
        ))}
      </ul>
      {failed === undefined ? null : (
        <p className="order-queue-refusal" role="alert">
          {messages.didNotChange(failed.title)}
        </p>
      )}
    </section>
  );
}

/**
 * One order: where it came from, if it is started, and its moves. An order to
 * make has Ready, and a ready order has Hand over.
 */
function PageTicket(
  props: Readonly<{
    entry: OrderQueueEntry;
    time: OrderTime;
    state: ReturnType<OrderQueue["advance"]["state"]>;
    move: (entry: OrderQueueEntry, action: OrderQueueAction) => void;
  }>,
): React.ReactNode {
  const { entry, state } = props;
  const messages = useMessages(ORDER_QUEUE_MESSAGES);
  const cafe = useMessages(CAFE_MESSAGES);
  const busy = state.kind === "running";
  const started =
    entry.preparation === "preparing" || entry.preparation === "completed";
  const making = entry.stage === "preparing";
  const canStart = making && !started && entry.preparation !== "not_needed";
  return (
    <OrderTicket
      entry={entry}
      time={props.time}
      label={ticketLabel(
        messages.kitchen,
        props.time,
        false,
        entry.pickupChosen,
      )}
      thumb="cell"
      meta={
        <>
          {messages.channels[entry.channel]}
          {making && started ? (
            <span className="order-queue-started">{messages.started}</span>
          ) : null}
        </>
      }
    >
      {state.kind === "failed" ? (
        <p className="order-queue-refusal" role="alert">
          {moveRefusal(state.error)}
        </p>
      ) : null}
      <div className="order-queue-actions">
        {canStart ? (
          <Button disabled={busy} onClick={() => props.move(entry, "start")}>
            {messages.start}
          </Button>
        ) : null}
        {making ? (
          <Button
            variant="primary"
            disabled={busy}
            aria-label={messages.kitchen.readyCode(entry.code)}
            onClick={() => props.move(entry, "ready")}
          >
            {busy ? cafe.saving : cafe.ready}
          </Button>
        ) : (
          <Button
            disabled={busy}
            aria-label={messages.kitchen.handOverCode(entry.code)}
            onClick={() => props.move(entry, "hand_over")}
          >
            {busy ? cafe.saving : cafe.handOver}
          </Button>
        )}
      </div>
    </OrderTicket>
  );
}
