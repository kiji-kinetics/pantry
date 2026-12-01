import React from "react";
import { useLocation, useNavigate } from "react-router";
import type {
  OrderQueueAction,
  OrderQueueEntry,
  SoldOutItem,
} from "@kiji-kinetics/control-api";
import { Button, ButtonLink, ProductThumb, useLatestRead, useMutation } from "@kiji-kinetics/ui/index";
import { pageAddress, pageLink } from "@kiji-kinetics/ui/page-address";
import { KitchenScreen } from "./kitchen-screen";
import { clockTime, orderTime } from "./order-times";
import { readSoldOutItems, writeSoldOut } from "./requests";
import {
  moveRefusal,
  useOrderQueue,
  type OrderQueue,
} from "./use-order-queue";
import "./order-queue.css";

/**
 * The staff order queue (Plan 40B phase 3): the shop's open pickups, as one
 * list for a tablet at the counter. With `?view=kitchen` the same orders show
 * as tickets on the whole screen (Plan 97).
 */
export function OrderQueueRoute(props: Readonly<{ organisationId: string }>): React.ReactNode {
  const { organisationId } = props;
  const queue = useOrderQueue(organisationId);
  const location = useLocation();
  const navigate = useNavigate();
  const { pathname, search } = pageAddress(location);
  if (new URLSearchParams(search).get("view") === "kitchen") {
    const list = pageLink(location, pathname);
    return <KitchenScreen
      queue={queue}
      close={() => void navigate(list.to, { state: list.state, replace: true })}
    />;
  }
  const kitchen = pageLink(location, `${pathname}?view=kitchen`);
  return <div className="order-queue">
    <ButtonLink to={kitchen.to} state={kitchen.state}>Kitchen screen</ButtonLink>
    <OpenOrders queue={queue} />
    <SoldOutToday organisationId={organisationId} reads={queue.soldOut} />
  </div>;
}

/**
 * Each order shows its code and what to make, and has one main action.
 */
function OpenOrders(props: Readonly<{ queue: OrderQueue }>): React.ReactNode {
  const { read, advance, now, lostSince } = props.queue;
  if (read.kind === "loading") return <p className="order-queue-note">Reading the open orders…</p>;
  if (read.kind === "failed")
    return <p className="order-queue-note" role="alert">The open orders could not be read. This page tries again.</p>;
  const preparing = read.value.filter((entry) => entry.stage === "preparing");
  const ready = read.value.filter((entry) => entry.stage === "ready");
  const row = (entry: OrderQueueEntry): React.ReactNode => {
    const state = advance.state(entry.fulfillmentId);
    return <OrderRow
      key={entry.fulfillmentId}
      entry={entry}
      now={now}
      busy={state.kind === "running"}
      refusal={state.kind === "failed" ? moveRefusal(state.error) : null}
      advance={(target, action) => advance.run(target.fulfillmentId, action).then(ignore)}
    />;
  };
  return <>
    {lostSince === null
      ? null
      : <p className="order-queue-refusal" role="alert">No connection since {clockTime(lostSince)}. New orders do not show here.</p>}
    <section aria-label="To prepare">
      <h2>To prepare <span>{preparing.length}</span></h2>
      {preparing.length === 0
        ? <p className="order-queue-note">No order waits.</p>
        : <ul>{preparing.map(row)}</ul>}
    </section>
    <section aria-label="Ready to collect">
      <h2>Ready to collect <span>{ready.length}</span></h2>
      {ready.length === 0
        ? <p className="order-queue-note">No order is ready.</p>
        : <ul>{ready.map(row)}</ul>}
    </section>
  </>;
}

/**
 * Items that staff can mark as sold out, for a drink with no stock count. The
 * mark ends at the shop's next midnight, on this device's clock zone.
 */
function SoldOutToday(props: Readonly<{
  organisationId: string;
  reads: OrderQueue["soldOut"];
}>): React.ReactNode {
  const { organisationId } = props;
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
  const failed = items?.find((item) => change.state(item.variantId).kind === "failed");

  if (items === null || items.length === 0) return null;
  return <section aria-label="Sold out today" className="order-queue-sold-out">
    <h2>Sold out today</h2>
    <p className="order-queue-note">A mark ends at midnight.</p>
    <ul>
      {items.map((item) => <li key={item.variantId} className="order-queue-sold-out-row" data-sold-out={item.soldOutUntil === null ? undefined : "true"}>
        <span className="order-queue-sold-out-name">
          {item.image == null ? null : <ProductThumb title={item.title} imageUrl={item.image.url} />}
          {item.title}
        </span>
        <Button disabled={change.state(item.variantId).kind === "running"} onClick={() => void change.run(item.variantId, item)}>
          {item.soldOutUntil === null ? "Mark sold out" : "Put back on sale"}
        </Button>
      </li>)}
    </ul>
    {failed === undefined ? null : <p className="order-queue-refusal" role="alert">{failed.title} did not change. Try again.</p>}
  </section>;
}

function OrderRow(props: Readonly<{
  entry: OrderQueueEntry;
  now: number;
  busy: boolean;
  refusal: string | null;
  advance: (entry: OrderQueueEntry, action: OrderQueueAction) => Promise<void>;
}>): React.ReactNode {
  const { entry } = props;
  const started = entry.preparation === "preparing" || entry.preparation === "completed";
  const canStart = entry.stage === "preparing" && !started && entry.preparation !== "not_needed";
  return <li className="order-queue-row" data-code={entry.code}>
    <div className="order-queue-code">
      <strong>{entry.code}</strong>
      <span>{orderTime(entry, props.now, NEVER_LATE).label}</span>
      <span>{entry.channel === "online" ? "QR order" : "Counter"}</span>
    </div>
    <ul className="order-queue-lines">
      {entry.lines.map((line, index) => <li key={index}>
        {line.image === null ? null : <ProductThumb title={line.title} imageUrl={line.image.url} />}
        <b>{line.quantity} ×</b> {line.title}
        {line.modifiers.length > 0 ? <small>{line.modifiers.join(", ")}</small> : null}
      </li>)}
    </ul>
    <div className="order-queue-actions">
      {entry.stage === "ready"
        ? <Button variant="primary" disabled={props.busy} onClick={() => void props.advance(entry, "hand_over")}>
            {props.busy ? "Saving…" : "Hand over"}
          </Button>
        : <>
            {canStart
              ? <Button disabled={props.busy} onClick={() => void props.advance(entry, "start")}>Start</Button>
              : started ? <span className="order-queue-started">Started</span> : null}
            <Button variant="primary" disabled={props.busy} onClick={() => void props.advance(entry, "ready")}>
              {props.busy ? "Saving…" : "Ready"}
            </Button>
          </>}
    </div>
    {props.refusal === null ? null : <p className="order-queue-refusal" role="alert">{props.refusal}</p>}
  </li>;
}

/** The list marks no order as late: the kitchen screen does. */
const NEVER_LATE = Number.POSITIVE_INFINITY;

function ignore(): void {}
