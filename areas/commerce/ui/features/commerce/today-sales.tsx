import React from "react";
import type { SalesBucket, SalesTimeline } from "@kiji-kinetics/control-api";

import { startOfDay, useLatestRead } from "@kiji-kinetics/ui/index";
import {
  ChartCard,
  ChartLegend,
  HeatGrid,
  PaceChart,
  type PacePoint,
} from "@kiji-kinetics/ui/charts";
import {
  formatMoneyMinor,
  formatMoneyMinorCompact,
} from "@kiji-kinetics/ui/formatting";
import { readSalesTimeline } from "../orders/requests";

/**
 * The sales of the Today page, from the sales timeline: what the shop sold
 * for each half hour. A sale is an order that is not cancelled, at the time
 * the buyer placed it.
 *
 * `TodaySales` is the "Sales today" card: the sales of the day as they add
 * up, against the same weekday last week, and where the day ends at the pace
 * of now.
 *
 * `TodayBusyHours` is the "Busy hours" card: how many orders each hour of
 * each weekday has, on average over the four weeks before today.
 *
 * `TodaySalesRead` reads the timeline for both: today again each five minutes
 * while the page is on screen, and the four weeks before one time. A closed
 * page reads nothing.
 */

const REFRESH_MS = 5 * 60_000;
const HOUR_MS = 60 * 60_000;
/** The weeks before today that the busy hours count. */
const WEEKS = 4;

type Read = ReturnType<typeof useLatestRead<SalesTimeline>>["read"];

type SalesRead = Readonly<{
  /** The local day of the page, as its start. */
  dayStart: number;
  today: Read;
  before: Read;
}>;

const SalesReadContext = React.createContext<SalesRead | null>(null);

function useSalesRead(): SalesRead {
  const read = React.useContext(SalesReadContext);
  if (read === null)
    throw new Error("A Today sales block needs TodaySalesRead above it.");
  return read;
}

/** The start of the local day that is `days` calendar days after `dayStart`. */
function dayAfter(dayStart: number, days: number): number {
  const date = new Date(dayStart);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

/** Reads the sales timeline for the sales blocks of Today below it. */
export function TodaySalesRead(
  props: Readonly<{ organisationId: string; children: React.ReactNode }>,
): React.ReactNode {
  const { organisationId } = props;
  // The day of the page. A page that stays open past midnight keeps its day
  // until the person opens Today again.
  const dayStart = React.useMemo(() => startOfDay(Date.now()), []);
  const readToday = React.useCallback(
    (signal: AbortSignal) =>
      readSalesTimeline(
        organisationId,
        { from: dayStart, to: dayAfter(dayStart, 1) },
        signal,
      ),
    [organisationId, dayStart],
  );
  const readBefore = React.useCallback(
    (signal: AbortSignal) =>
      readSalesTimeline(
        organisationId,
        { from: dayAfter(dayStart, -7 * WEEKS), to: dayStart },
        signal,
      ),
    [organisationId, dayStart],
  );
  const { read: today } = useLatestRead(readToday, {
    everyMs: REFRESH_MS,
    pauseWhenHidden: true,
  });
  const { read: before } = useLatestRead(readBefore);
  const value = React.useMemo(
    () => ({ dayStart, today, before }),
    [dayStart, today, before],
  );
  return (
    <SalesReadContext.Provider value={value}>
      {props.children}
    </SalesReadContext.Provider>
  );
}

/** The currency that took the most in these buckets; null for no bucket. */
function mainCurrency(buckets: readonly SalesBucket[]): string | null {
  const totals = new Map<string, number>();
  for (const bucket of buckets)
    totals.set(
      bucket.currency,
      (totals.get(bucket.currency) ?? 0) + bucket.amountMinor,
    );
  let best: string | null = null;
  for (const [currency, total] of totals) {
    if (best === null || total > (totals.get(best) ?? 0)) best = currency;
  }
  return best;
}

/** The sales of one stretch of time. They count evenly through the stretch. */
type Stretch = Readonly<{ start: number; end: number; amountMinor: number }>;

function totalUntil(list: readonly Stretch[], at: number): number {
  let total = 0;
  for (const stretch of list) {
    if (at <= stretch.start) continue;
    total +=
      at >= stretch.end
        ? stretch.amountMinor
        : (stretch.amountMinor * (at - stretch.start)) /
          (stretch.end - stretch.start);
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
  today: readonly Stretch[],
  before: readonly Stretch[],
  dayStart: number,
  now: number,
): Pace | null {
  const all = [...today, ...before];
  if (all.length === 0) return null;
  const first = Math.min(...all.map((stretch) => stretch.start));
  const last = Math.max(now, ...all.map((stretch) => stretch.end));
  const start = Math.max(dayStart, Math.floor(first / HOUR_MS) * HOUR_MS);
  const end = Math.max(
    start + 4 * HOUR_MS,
    Math.min(dayAfter(dayStart, 1), Math.ceil(last / HOUR_MS) * HOUR_MS),
  );
  const steps: number[] = [];
  for (let at = start; at <= end; at += HOUR_MS / 2) steps.push(at);
  const total = totalUntil(today, now);
  const beforeNow = totalUntil(before, now);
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
    before:
      before.length === 0
        ? []
        : steps.map((at) => ({ at, value: totalUntil(before, at) })),
    projection,
    total,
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

export function TodaySales(): React.ReactNode {
  const { dayStart, today, before } = useSalesRead();
  if (today.kind === "loading" || before.kind === "loading")
    return <ChartCard title="Sales today" line="Loading…" wide />;
  if (today.kind === "failed")
    return (
      <ChartCard title="Sales today" line="The sales could not be read." wide />
    );
  const weekday = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
  }).format(new Date(dayStart));
  const weekBefore = dayAfter(dayStart, -7);
  const lastWeek =
    before.kind === "ready"
      ? before.value.buckets.filter((bucket) => {
          const at = Date.parse(bucket.start);
          return at >= weekBefore && at < dayAfter(weekBefore, 1);
        })
      : [];
  const currency =
    mainCurrency(today.value.buckets) ?? mainCurrency(lastWeek) ?? null;
  const now = Math.min(today.readAt, dayAfter(dayStart, 1));
  const bucketMs = today.value.bucketMinutes * 60_000;
  const todayBuckets = today.value.buckets.filter(
    (bucket) => bucket.currency === currency,
  );
  const pace = paceOf(
    todayBuckets.map((bucket) => {
      const start = Date.parse(bucket.start);
      // The half hour of now holds only what the shop sold so far.
      return {
        start,
        end: Math.max(start + 1, Math.min(start + bucketMs, now)),
        amountMinor: bucket.amountMinor,
      };
    }),
    lastWeek
      .filter((bucket) => bucket.currency === currency)
      .map((bucket) => {
        const start = Date.parse(bucket.start) - weekBefore + dayStart;
        return {
          start,
          end: start + bucketMs,
          amountMinor: bucket.amountMinor,
        };
      }),
    dayStart,
    now,
  );
  if (pace === null || currency === null)
    return (
      <ChartCard
        title="Sales today"
        line={`No sale yet today, and none last ${weekday}.`}
        wide
      />
    );
  const orders = todayBuckets.reduce(
    (count, bucket) => count + bucket.orders,
    0,
  );
  const money = (value: number): string => formatMoneyMinor(value, currency);
  return (
    <ChartCard
      title="Sales today"
      line={
        <>
          {money(pace.total)} so far from{" "}
          {orders === 1 ? "1 order" : `${orders} orders`}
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
          {today.value.truncated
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

/** Monday is the first row. */
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];

function weekdayName(weekday: number, width: "short" | "long"): string {
  // The fifth of January 2025 is a Sunday.
  return new Intl.DateTimeFormat(undefined, { weekday: width }).format(
    new Date(2025, 0, 5 + weekday),
  );
}

function hourName(hour: number): string {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric" }).format(
    new Date(2025, 0, 5, hour),
  );
}

export function TodayBusyHours(): React.ReactNode {
  const { dayStart, before } = useSalesRead();
  if (before.kind === "loading")
    return <ChartCard title="Busy hours" line="Loading…" />;
  if (before.kind === "failed")
    return <ChartCard title="Busy hours" line="The sales could not be read." />;
  // The orders of each weekday and local hour, added over the weeks.
  const orders = new Map<number, number>();
  let firstHour = 24;
  let lastHour = -1;
  for (const bucket of before.value.buckets) {
    const at = new Date(bucket.start);
    const hour = at.getHours();
    const key = at.getDay() * 24 + hour;
    orders.set(key, (orders.get(key) ?? 0) + bucket.orders);
    firstHour = Math.min(firstHour, hour);
    lastHour = Math.max(lastHour, hour);
  }
  if (lastHour < 0)
    return (
      <ChartCard
        title="Busy hours"
        line={`The shop took no order in the ${WEEKS} weeks before today.`}
      />
    );
  const hours: number[] = [];
  for (let hour = firstHour; hour <= lastHour; hour += 1) hours.push(hour);
  const most = Math.max(...orders.values());
  let busiest = { weekday: 0, hour: firstHour };
  for (const [key, count] of orders) {
    if (count === most)
      busiest = { weekday: Math.floor(key / 24), hour: key % 24 };
  }
  const today = new Date(dayStart).getDay();
  const nowHour = new Date().getHours();
  const perWeek = Math.round((most / WEEKS) * 10) / 10;
  return (
    <ChartCard
      title="Busy hours"
      line={
        <>
          The busiest hour is {weekdayName(busiest.weekday, "long")} at{" "}
          {hourName(busiest.hour)}:{" "}
          {perWeek === 1 ? "1 order" : `${perWeek} orders`} on average, from the
          last {WEEKS} weeks. The frame is now.
          {before.value.truncated
            ? " The weeks have more orders than this chart counts."
            : null}
        </>
      }
    >
      <HeatGrid
        height={200}
        rows={WEEKDAYS.map((weekday) => ({
          label: weekdayName(weekday, "short"),
          strong: weekday === today,
        }))}
        columns={hours.map(hourName)}
        shares={WEEKDAYS.map((weekday) =>
          hours.map((hour) => (orders.get(weekday * 24 + hour) ?? 0) / most),
        )}
        mark={
          hours.includes(nowHour)
            ? { row: WEEKDAYS.indexOf(today), column: hours.indexOf(nowHour) }
            : null
        }
        label="Orders for each hour of each weekday"
      />
    </ChartCard>
  );
}
