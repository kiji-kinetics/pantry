import React from "react";
import type { OrderTime, OrderTimesWindow } from "@purin-labs/control-api";

import { startOfDay, useLatestRead } from "@purin-labs/ui/index";
import {
  ChartCard,
  ChartLegend,
  PaceChart,
  type PacePoint,
} from "@purin-labs/ui/charts";
import {
  formatMoneyMinor,
  formatMoneyMinorCompact,
} from "@purin-labs/ui/formatting";
import { readOrderTimes } from "../orders/requests";

/**
 * The "Sales today" card of the Today page: the sales of the day as they add
 * up, against the same weekday last week, and where the day ends at the pace
 * of now. A sale is an order that is not cancelled, at the time the buyer
 * placed it; the Orders page reads the same orders.
 *
 * The card reads today again each five minutes while the page is on screen,
 * and last week one time. A closed page reads nothing.
 */

const REFRESH_MS = 5 * 60_000;
const HOUR_MS = 60 * 60_000;
const STEP_MS = HOUR_MS / 2;

type Sale = Readonly<{ at: number; amountMinor: number }>;

function sales(window: OrderTimesWindow): readonly Sale[] {
  return window.orders
    .filter((order: OrderTime) => order.stage !== "cancelled")
    .map((order) => ({
      at: Date.parse(order.placedAt),
      amountMinor: order.amount.amountMinor,
    }))
    .sort((left, right) => left.at - right.at);
}

/** The start of the local day that is `days` calendar days before `at`. */
function dayBefore(at: number, days: number): number {
  const date = new Date(startOfDay(at));
  date.setDate(date.getDate() - days);
  return date.getTime();
}

/** The local day after the day that starts at `dayStart`. */
function nextDay(dayStart: number): number {
  return dayBefore(dayStart, -1);
}

function totalUntil(list: readonly Sale[], at: number): number {
  let total = 0;
  for (const sale of list) {
    if (sale.at > at) break;
    total += sale.amountMinor;
  }
  return total;
}

type Pace = Readonly<{
  start: number;
  end: number;
  ticks: readonly number[];
  current: readonly PacePoint[];
  before: readonly PacePoint[];
  projection: readonly PacePoint[];
  total: number;
  orders: number;
  /** Today against last week at this time of day, as a share; null for no base. */
  against: number | null;
  /** The total at the end of the day at the pace of now; null for none. */
  projected: number | null;
}>;

/**
 * The pace of the day. `before` holds the sales of last week with each time
 * moved to today, so both days share one clock.
 */
function paceOf(
  today: readonly Sale[],
  before: readonly Sale[],
  dayStart: number,
  now: number,
): Pace | null {
  const all = [...today, ...before];
  if (all.length === 0) return null;
  const first = Math.min(...all.map((sale) => sale.at));
  const last = Math.max(now, ...all.map((sale) => sale.at));
  const start = Math.max(dayStart, Math.floor(first / HOUR_MS) * HOUR_MS);
  const end = Math.max(
    start + 4 * HOUR_MS,
    Math.min(nextDay(dayStart), Math.ceil(last / HOUR_MS) * HOUR_MS),
  );
  const steps: number[] = [];
  for (let at = start; at <= end; at += STEP_MS) steps.push(at);
  const total = totalUntil(today, now);
  const beforeNow = totalUntil(before, now);
  const beforeLine = steps.map((at) => ({ at, value: totalUntil(before, at) }));
  const ratio = beforeNow > 0 ? total / beforeNow : null;
  const projection =
    ratio === null || now >= end
      ? []
      : [now, ...steps.filter((at) => at > now)].map((at) => ({
          at,
          value: total + (totalUntil(before, at) - beforeNow) * ratio,
        }));
  const ticks: number[] = [];
  for (let at = start; at <= end; at += HOUR_MS) {
    if (new Date(at).getHours() % 2 === 0) ticks.push(at);
  }
  return {
    start,
    end,
    ticks,
    current: [
      ...steps
        .filter((at) => at < now)
        .map((at) => ({ at, value: totalUntil(today, at) })),
      { at: Math.min(now, end), value: total },
    ],
    before: before.length === 0 ? [] : beforeLine,
    projection,
    total,
    orders: today.filter((sale) => sale.at <= now).length,
    against: ratio === null ? null : ratio - 1,
    projected: projection[projection.length - 1]?.value ?? null,
  };
}

function formatHour(at: number): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(at));
}

function signedPercent(share: number): string {
  const percent = Math.round(share * 100);
  return `${percent < 0 ? "−" : "+"}${Math.abs(percent)}%`;
}

export function TodaySales(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  // The day of the page. A page that stays open past midnight keeps its day
  // until the person opens Today again.
  const dayStart = React.useMemo(() => startOfDay(Date.now()), []);
  const weekBefore = React.useMemo(() => dayBefore(dayStart, 7), [dayStart]);
  const readToday = React.useCallback(
    (signal: AbortSignal) =>
      readOrderTimes(
        organisationId,
        { from: dayStart, to: nextDay(dayStart) },
        signal,
      ),
    [organisationId, dayStart],
  );
  const readBefore = React.useCallback(
    (signal: AbortSignal) =>
      readOrderTimes(
        organisationId,
        { from: weekBefore, to: nextDay(weekBefore) },
        signal,
      ),
    [organisationId, weekBefore],
  );
  const { read: today } = useLatestRead(readToday, {
    everyMs: REFRESH_MS,
    pauseWhenHidden: true,
  });
  const { read: before } = useLatestRead(readBefore);
  if (today.kind === "loading" || before.kind === "loading")
    return <ChartCard title="Sales today" line="Loading…" wide />;
  if (today.kind === "failed")
    return (
      <ChartCard title="Sales today" line="The sales could not be read." wide />
    );
  const weekday = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
  }).format(new Date(dayStart));
  const currency =
    today.value.orders[0]?.amount.currency ??
    (before.kind === "ready"
      ? before.value.orders[0]?.amount.currency
      : undefined);
  const pace = paceOf(
    sales(today.value),
    before.kind === "ready"
      ? sales(before.value).map((sale) => ({
          ...sale,
          at: sale.at - weekBefore + dayStart,
        }))
      : [],
    dayStart,
    Math.min(today.readAt, nextDay(dayStart)),
  );
  if (pace === null || currency === undefined)
    return (
      <ChartCard
        title="Sales today"
        line={`No sale yet today, and none last ${weekday}.`}
        wide
      />
    );
  const money = (value: number): string => formatMoneyMinor(value, currency);
  const truncated =
    today.value.truncated ||
    (before.kind === "ready" && before.value.truncated);
  return (
    <ChartCard
      title="Sales today"
      line={
        <>
          {money(pace.total)} so far from{" "}
          {pace.orders === 1 ? "1 order" : `${pace.orders} orders`}
          {pace.against === null ? null : (
            <>
              ,{" "}
              <span data-tone={pace.against < 0 ? "bad" : "ok"}>
                {signedPercent(pace.against)}
              </span>{" "}
              on last {weekday}
            </>
          )}
          .
          {pace.projected === null
            ? null
            : ` At this pace the day ends near ${formatMoneyMinorCompact(pace.projected, currency)}.`}
          {truncated
            ? " The day has more orders than this chart counts."
            : null}
        </>
      }
      legend={
        <ChartLegend
          items={[
            { mark: "line", label: "Today" },
            ...(pace.before.length === 0
              ? []
              : [{ mark: "dots" as const, label: `Last ${weekday}` }]),
            ...(pace.projection.length === 0
              ? []
              : [{ mark: "dash" as const, label: "At this pace" }]),
          ]}
        />
      }
      wide
    >
      <PaceChart
        height={210}
        start={pace.start}
        end={pace.end}
        ticks={pace.ticks}
        current={pace.current}
        before={pace.before}
        projection={pace.projection}
        formatValue={(value) => formatMoneyMinorCompact(value, currency)}
        formatTime={formatHour}
        mark={`Now ${money(pace.total)}`}
        label={`Sales today against last ${weekday}`}
      />
    </ChartCard>
  );
}
