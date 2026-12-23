import { PORTAL_PAGE_TABS } from "@kiji-kinetics/control-api";
import { useSurfacePlace } from "@kiji-kinetics/ui/features/surface-observation";
import React from "react";
import { useNavigate } from "react-router";
import type { OrderTime } from "@kiji-kinetics/control-api";

import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  duration,
  nowIn,
  periodWords,
  TimeLanes,
  TimeLanesFrame,
  TimeLanesKey,
  TimeLanesNote,
  usePeriod,
  usePeriodRange,
  usePeriodRead,
  ViewSwitch,
  type PeriodControl,
  type PeriodWindow,
  type TimeLanesItem,
  type TimeLanesSection,
  type TimeLanesStatus,
  type TimeLanesStep,
  type TimeLanesTone,
} from "@kiji-kinetics/ui/index";
import { readOrderTimes } from "./requests";
import { NeedsReview } from "./needs-review";
import { ORDERS_MESSAGES, type OrdersText } from "./orders-messages";

// How long each order took: a bar from when it was placed to when its stage
// began, or to now for an order that is still preparing. An order is late only
// against the time the shop itself promised, so late orders come first and no
// target is made up here.

function sections(text: OrdersText): readonly TimeLanesSection[] {
  const names = text.timeline.sections;
  return [
    { key: "late", name: names.late, emphasis: true },
    { key: "preparing", name: names.preparing, emphasis: false },
    { key: "ready", name: names.ready, emphasis: false },
    { key: "finished", name: names.finished, emphasis: false },
    { key: "cancelled", name: names.cancelled, emphasis: false },
  ];
}

/** When the order stopped being worked on; now for one still preparing. */
function endOf(order: OrderTime, clock: number): number {
  return order.stageAt === null ? clock : Date.parse(order.stageAt);
}

/** The time the order ran past its promise, or zero. */
function lateBy(order: OrderTime, clock: number): number {
  if (order.expectedBy === null || order.stage === "cancelled") return 0;
  return Math.max(endOf(order, clock) - Date.parse(order.expectedBy), 0);
}

function linesLabel(text: OrdersText, order: OrderTime): string {
  const first = order.lines[0];
  if (first === undefined) return text.order;
  const title = first.title ?? text.timeline.item;
  const more = order.lines.length - 1;
  return more === 0
    ? text.timeline.oneLine(title, String(first.quantity))
    : text.timeline.moreLines(title, String(more));
}

function orderItem(
  text: OrdersText,
  order: OrderTime,
  clock: number,
  onOpen: (orderId: string) => void,
): TimeLanesItem {
  const words = text.timeline;
  const late = lateBy(order, clock);
  const start = Date.parse(order.placedAt);
  const end = Math.max(endOf(order, clock), start);
  const tone: TimeLanesTone =
    late > 0
      ? "red"
      : order.stage === "preparing"
        ? "violet"
        : order.stage === "ready"
          ? "blue"
          : order.stage === "finished"
            ? "green"
            : "grey";
  const steps: TimeLanesStep[] = [
    { at: start, text: words.placed, tone: "info" },
    ...(order.expectedBy === null
      ? []
      : [
          {
            at: Date.parse(order.expectedBy),
            text: words.promisedBy,
            tone: "wait" as const,
          },
        ]),
    order.stageAt === null
      ? { at: null, text: words.stillPreparing, tone: "info" as const }
      : {
          at: Date.parse(order.stageAt),
          text:
            order.stage === "ready"
              ? words.readyForBuyer
              : order.stage === "finished"
                ? words.handedOver
                : words.sections.cancelled,
          tone:
            order.stage === "cancelled"
              ? ("failed" as const)
              : ("done" as const),
        },
  ];
  return {
    id: order.orderId,
    section: late > 0 ? "late" : order.stage,
    start,
    end,
    title: `${order.code} · ${linesLabel(text, order)}`,
    untitled: false,
    suffix:
      late > 0
        ? words.late(duration(late))
        : order.stage === "cancelled"
          ? words.sections.cancelled
          : duration(end - start),
    suffixTone: late > 0 ? "red" : "grey",
    tone,
    avatar: {
      tone,
      letter: words.channelLetters[order.channel],
      // The photo of the first line's product, when it has one.
      image: order.lines[0]?.image?.url,
    },
    waits: [],
    parent: null,
    muted: order.stage === "finished" && late === 0,
    card: {
      meta: `${words.channels[order.channel]} · ${formatMoneyMinor(order.amount.amountMinor, order.amount.currency)}`,
      steps,
      note: late > 0 && order.stage === "finished" ? words.lateNote : null,
      action: { label: words.openOrder, run: () => onOpen(order.orderId) },
    },
  };
}

function OrderTimeLanes(props: {
  readonly control: PeriodControl;
  readonly clock: number;
  readonly orders: readonly OrderTime[];
  readonly truncated: boolean;
  readonly onOpen: (orderId: string) => void;
  readonly status?: TimeLanesStatus;
}): React.ReactNode {
  const { control, clock, orders, onOpen } = props;
  const { period } = control;
  const text = useMessages(ORDERS_MESSAGES);
  const words = text.timeline;
  const [range, setRange] = usePeriodRange(period);
  const now = nowIn(period, clock);
  const items = orders.map((order) => orderItem(text, order, clock, onOpen));
  const count = (section: string): number =>
    items.filter((item) => item.section === section).length;
  const placed = orders.filter((order) => order.stage !== "cancelled");
  const done = placed.filter((order) => order.stageAt !== null);
  const average =
    done.length === 0
      ? null
      : done.reduce(
          (sum, order) =>
            sum + (endOf(order, clock) - Date.parse(order.placedAt)),
          0,
        ) / done.length;
  return (
    <TimeLanesFrame
      control={control}
      now={now}
      {...(props.status === undefined ? {} : { status: props.status })}
      range={range}
      onFit={() => setRange(null)}
      summary={
        <>
          <span>{words.orders(placed.length)}</span>
          {count("late") > 0 ? (
            <span className="time-lanes-summary-failed">
              {words.lateCount(count("late"))}
            </span>
          ) : null}
          {average === null ? null : (
            <span>{words.average(duration(average))}</span>
          )}
        </>
      }
      notes={
        props.truncated ? (
          <TimeLanesNote>{words.truncated(periodWords(period))}</TimeLanesNote>
        ) : null
      }
      empty={
        items.length === 0
          ? {
              title: words.empty(periodWords(period)),
              detail: words.emptyDetail,
            }
          : null
      }
    >
      <TimeLanes
        label={words.label}
        sections={sections(text)}
        items={items}
        bounds={[period.from, period.to]}
        now={now}
        range={range}
        onRange={setRange}
        legend={
          <TimeLanesKey
            owners={[
              { tone: "red", letter: "!", name: words.sections.late },
              ...legendChannels(orders).map((channel) => ({
                tone: "violet" as const,
                letter: words.channelLetters[channel],
                name: words.channels[channel],
              })),
            ]}
            link={null}
          />
        }
      />
    </TimeLanesFrame>
  );
}

/**
 * The channels of the key: online and the counter always, a marketplace or an
 * agent only when an order of the period came from one.
 */
function legendChannels(
  orders: readonly OrderTime[],
): readonly OrderTime["channel"][] {
  const sold = new Set(orders.map((order) => order.channel));
  return (["online", "counter", "marketplace", "agent"] as const).filter(
    (channel) =>
      channel === "online" || channel === "counter" || sold.has(channel),
  );
}

/** The order times of a period. It reads when it opens and on each change. */
function OrderTimes(props: {
  readonly organisationId: string;
  readonly onOpen: (orderId: string) => void;
}): React.ReactNode {
  const { organisationId } = props;
  const words = useMessages(ORDERS_MESSAGES).timeline;
  const control = usePeriod();
  const reader = React.useCallback(
    (window: PeriodWindow, signal: AbortSignal) =>
      readOrderTimes(organisationId, window, signal),
    [organisationId],
  );
  const read = usePeriodRead(control, reader, {
    record: `order-times:${organisationId}`,
    loading: words.loading,
    failed: words.failed,
    empty: (window) => window.orders.length === 0,
  });
  return (
    <OrderTimeLanes
      control={control}
      clock={Date.now()}
      orders={read.value?.orders ?? []}
      truncated={read.value?.truncated ?? false}
      onOpen={props.onOpen}
      status={read.status}
    />
  );
}

const ORDER_VIEWS = PORTAL_PAGE_TABS.orders;

type OrderView = (typeof ORDER_VIEWS)[number];

function orderViews(
  text: OrdersText,
): readonly Readonly<{ view: OrderView; name: string }>[] {
  return ORDER_VIEWS.map((view) => ({ view, name: text.views[view] }));
}

/**
 * The order list, its timeline and the items that need review, for staff who
 * work the orders.
 */
export function OrdersDisplay(props: {
  readonly organisationId: string;
  readonly orderHref: (orderId: string) => string;
  readonly list: React.ReactNode;
  /** An owner or admin may send a resolution for approval. */
  readonly canResolve: boolean;
}): React.ReactNode {
  const text = useMessages(ORDERS_MESSAGES);
  const [view, setView] = React.useState<OrderView>("list");
  useSurfacePlace({ page: "orders", tab: { open: view, show: setView } });
  const navigate = useNavigate();
  const { orderHref } = props;
  const open = React.useCallback(
    (orderId: string) => void navigate(orderHref(orderId)),
    [navigate, orderHref],
  );
  return (
    <>
      <div className="orders-display">
        <ViewSwitch
          label={text.showAs}
          value={view}
          views={orderViews(text)}
          onChange={setView}
        />
        {view === "timeline" ? (
          <OrderTimes organisationId={props.organisationId} onOpen={open} />
        ) : null}
      </div>
      {view === "list" ? props.list : null}
      {view === "review" ? (
        <NeedsReview
          organisationId={props.organisationId}
          canResolve={props.canResolve}
          orderHref={orderHref}
        />
      ) : null}
    </>
  );
}
