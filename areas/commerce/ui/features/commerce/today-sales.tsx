import React from "react";
import type { SalesTimeline } from "@kiji-kinetics/control-api";

import {
  dayAfter,
  useLatestRead,
  weekdayAndHour,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import {
  ChartCard,
  ChartLegend,
  GlanceTile,
  HeatGrid,
  PaceChart,
  PaceSpark,
} from "@kiji-kinetics/ui/charts";
import {
  formatMoneyMinor,
  formatMoneyMinorCompact,
} from "@kiji-kinetics/ui/formatting";
import { readSalesTimeline } from "../orders/requests";
import {
  sameDayLastWeek,
  salesOfDay,
  type SalesDay,
  type ShopClock,
} from "./sales-day";
import { useShopTodaySales, waitForDay } from "./shop-today-read";
import { TODAY_MESSAGES } from "./today-messages";

/**
 * The sales of the Today page, from the sales timeline: what the shop sold
 * for each half hour. A sale is an order that is not cancelled, at the time
 * the buyer placed it. The day is the shop's: it starts at midnight in the
 * zone of the shop hours, as the day close counts it, and each time and
 * weekday is on that clock.
 *
 * `TodaySales` is the "Sales today" card: the sales of the day as they add
 * up, against the same weekday last week, and where the day ends at the pace
 * of now.
 *
 * `TodayBusyHours` is the "Busy hours" card: how many orders each hour of
 * each weekday has, on average over the four weeks before today.
 *
 * `TodaySalesRead` reads the timeline for both: today again each five minutes
 * while the page is on screen, and the four weeks before one time, when the
 * read of today has settled the shop's day. A closed page reads nothing.
 */

const REFRESH_MS = 5 * 60_000;
/** The weeks before today that the busy hours count. */
const WEEKS = 4;

type Read = ReturnType<typeof useLatestRead<SalesTimeline>>["read"];

type SalesRead = Readonly<{
  /** The shop's day of the page. */
  clock: ShopClock;
  /** True when `clock` is the shop's, or no answer can name it. */
  settled: boolean;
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

/** Reads the sales timeline for the sales blocks of Today below it. */
export function TodaySalesRead(
  props: Readonly<{ organisationId: string; children: React.ReactNode }>,
): React.ReactNode {
  const { organisationId } = props;
  const { clock, today, settled } = useShopTodaySales(organisationId, {
    everyMs: REFRESH_MS,
    pauseWhenHidden: true,
  });
  const readBefore = React.useCallback(
    (signal: AbortSignal) =>
      readSalesTimeline(
        organisationId,
        {
          from: dayAfter(clock.dayStart, -7 * WEEKS, clock.timeZone),
          to: clock.dayStart,
        },
        signal,
      ),
    [organisationId, clock],
  );
  const { read: before } = useLatestRead(
    settled ? readBefore : waitForDay<SalesTimeline>,
  );
  const value = React.useMemo(
    () => ({ clock, settled, today, before }),
    [clock, settled, today, before],
  );
  return (
    <SalesReadContext.Provider value={value}>
      {props.children}
    </SalesReadContext.Provider>
  );
}

/**
 * The shop's day for a block of Today that reads its own records (the product
 * mix, the payouts): the clock of `TodaySalesRead` once it knows the shop's
 * zone, null before.
 */
export function useTodayShopClock(): ShopClock | null {
  const read = useSalesRead();
  return read.settled ? read.clock : null;
}

/** The zone option of `Intl` for a clock: none for the browser's. */
function zoneOf(clock: ShopClock): { timeZone?: string } {
  return clock.timeZone === null ? {} : { timeZone: clock.timeZone };
}

function formatHour(at: number, clock: ShopClock): string {
  return new Intl.DateTimeFormat(portalLocale(), {
    hour: "numeric",
    minute: "2-digit",
    ...zoneOf(clock),
  }).format(new Date(at));
}

function signedPercent(share: number): string {
  const percent = Math.round(share * 100);
  return `${percent < 0 ? "−" : "+"}${Math.abs(percent)}%`;
}

const HOUR_MS = 60 * 60_000;

/**
 * The time axis of a day with no sale: from 7:00 to 21:00 on the shop's
 * clock, with a tick each two hours from 8:00.
 */
function quietDay(clock: ShopClock): Readonly<{
  start: number;
  end: number;
  ticks: readonly number[];
}> {
  const start = clock.dayStart + 7 * HOUR_MS;
  const end = clock.dayStart + 21 * HOUR_MS;
  const ticks: number[] = [];
  for (let at = start + HOUR_MS; at < end; at += 2 * HOUR_MS) ticks.push(at);
  return { start, end, ticks };
}

/** The sales of the day for the card and for the tile, from one read. */
type DayRead =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed" }>
  | Readonly<{
      kind: "ready";
      /** Null for a day with no sale today or last week. */
      day: SalesDay | null;
      clock: ShopClock;
      /** The weekday of the day: "Tuesday" and "Tue". */
      weekday: string;
      weekdayShort: string;
      truncated: boolean;
      /** When the answer came, once it is old; else null. */
      oldSince: number | null;
    }>;

function useSalesDay(): DayRead {
  const { clock, today, before } = useSalesRead();
  if (today.kind === "loading" || before.kind === "loading")
    return { kind: "loading" };
  if (today.kind === "failed") return { kind: "failed" };
  const weekdayOf = (width: "long" | "short"): string =>
    new Intl.DateTimeFormat(portalLocale(), {
      weekday: width,
      ...zoneOf(clock),
    }).format(new Date(clock.dayStart));
  const lastWeek =
    before.kind === "ready" ? sameDayLastWeek(before.value.buckets, clock) : [];
  return {
    kind: "ready",
    day: salesOfDay(today.value, today.readAt, clock, lastWeek),
    clock,
    weekday: weekdayOf("long"),
    weekdayShort: weekdayOf("short"),
    truncated: today.value.truncated,
    oldSince: today.oldSince,
  };
}

/**
 * The Sales tile of the strip: the sales of the day so far as one figure,
 * above the line of the day against the same weekday last week.
 */
export function TodaySalesTile(
  props: Readonly<{ salesHref: string }>,
): React.ReactNode {
  const read = useSalesDay();
  const messages = useMessages(TODAY_MESSAGES);
  const text = messages.now.sales;
  if (read.kind !== "ready")
    return (
      <GlanceTile
        title={text.title}
        to={props.salesHref}
        value={null}
        note={read.kind === "loading" ? messages.loading : messages.now.failed}
      />
    );
  const { day, clock } = read;
  if (day === null)
    return (
      <GlanceTile
        title={text.title}
        to={props.salesHref}
        value="0"
        note={text.none}
        oldSince={read.oldSince}
      >
        <PaceSpark {...quietDay(clock)} current={[]} before={[]} />
      </GlanceTile>
    );
  const { pace, currency } = day;
  const full = formatMoneyMinor(pace.total, currency);
  return (
    <GlanceTile
      title={text.title}
      to={props.salesHref}
      // A long amount takes its short form, so that it stays in the tile.
      value={
        full.length > 8 ? formatMoneyMinorCompact(pace.total, currency) : full
      }
      // The tile has room for one fact: the pace against last week, else
      // the orders. The card below says both.
      note={
        pace.against === null
          ? text.orders(day.orders)
          : text.against(
              <span data-tone={pace.against < 0 ? "bad" : "ok"}>
                {signedPercent(pace.against)}
              </span>,
              read.weekdayShort,
            )
      }
      oldSince={read.oldSince}
    >
      <PaceSpark
        start={pace.start}
        end={pace.end}
        current={pace.current}
        before={pace.before}
      />
    </GlanceTile>
  );
}

export function TodaySales(): React.ReactNode {
  const read = useSalesDay();
  const messages = useMessages(TODAY_MESSAGES);
  const text = messages.sales;
  if (read.kind === "loading")
    return <ChartCard title={text.title} line={messages.loading} wide />;
  if (read.kind === "failed")
    return <ChartCard title={text.title} line={text.failed} wide />;
  const { day, clock, weekday } = read;
  // A day with no sale keeps the shape of the chart: the hours of a day and
  // a flat line up to now.
  if (day === null) {
    const quiet = quietDay(clock);
    const now = Math.min(Date.now(), quiet.end);
    return (
      <ChartCard
        title={text.title}
        line={text.noSale(weekday)}
        oldSince={read.oldSince}
        wide
      >
        <PaceChart
          height={210}
          {...quiet}
          current={
            now <= quiet.start
              ? []
              : [
                  { at: quiet.start, value: 0 },
                  { at: now, value: 0 },
                ]
          }
          before={[]}
          projection={[]}
          formatValue={() => ""}
          formatTime={(at) => formatHour(at, clock)}
          mark=""
          label={text.chartLabel(weekday)}
        />
      </ChartCard>
    );
  }
  const { currency, pace, orders, channels } = day;
  const money = (value: number): string => formatMoneyMinor(value, currency);
  return (
    <ChartCard
      title={text.title}
      line={
        <>
          {text.soFar(money(pace.total), orders)}
          {pace.against === null
            ? null
            : text.against(
                <span data-tone={pace.against < 0 ? "bad" : "ok"}>
                  {signedPercent(pace.against)}
                </span>,
                weekday,
              )}
          {text.end}
          {pace.projected === null
            ? null
            : text.projected(formatMoneyMinorCompact(pace.projected, currency))}
          {channels.counter === orders ? null : text.channels(channels)}
          {read.truncated ? text.truncated : null}
        </>
      }
      legend={
        <ChartLegend
          items={[
            { mark: "line", label: text.today },
            ...(pace.before.length === 0
              ? []
              : [{ mark: "dots" as const, label: text.lastWeekday(weekday) }]),
            ...(pace.projection.length === 0
              ? []
              : [{ mark: "dash" as const, label: text.atThisPace }]),
          ]}
        />
      }
      oldSince={read.oldSince}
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
        formatTime={(at) => formatHour(at, clock)}
        mark={text.now(money(pace.total))}
        label={text.chartLabel(weekday)}
      />
    </ChartCard>
  );
}

/** Monday is the first row. */
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];

function weekdayName(weekday: number, width: "short" | "long"): string {
  // The fifth of January 2025 is a Sunday.
  return new Intl.DateTimeFormat(portalLocale(), { weekday: width }).format(
    new Date(2025, 0, 5 + weekday),
  );
}

function hourName(hour: number): string {
  return new Intl.DateTimeFormat(portalLocale(), { hour: "numeric" }).format(
    new Date(2025, 0, 5, hour),
  );
}

export function TodayBusyHours(): React.ReactNode {
  const { clock, before } = useSalesRead();
  const messages = useMessages(TODAY_MESSAGES);
  const text = messages.busyHours;
  if (before.kind === "loading")
    return <ChartCard title={text.title} line={messages.loading} />;
  if (before.kind === "failed")
    return <ChartCard title={text.title} line={messages.sales.failed} />;
  // The orders of each weekday and hour of the shop, added over the weeks.
  const orders = new Map<number, number>();
  let firstHour = 24;
  let lastHour = -1;
  for (const bucket of before.value.buckets) {
    const { weekday, hour } = weekdayAndHour(
      Date.parse(bucket.start),
      clock.timeZone,
    );
    const key = weekday * 24 + hour;
    orders.set(key, (orders.get(key) ?? 0) + bucket.orders);
    firstHour = Math.min(firstHour, hour);
    lastHour = Math.max(lastHour, hour);
  }
  // With no order in the weeks, the grid keeps its shape: the hours of a day.
  const quiet = lastHour < 0;
  if (quiet) {
    firstHour = 8;
    lastHour = 19;
  }
  const hours: number[] = [];
  for (let hour = firstHour; hour <= lastHour; hour += 1) hours.push(hour);
  const most = Math.max(1, ...orders.values());
  let busiest = { weekday: 0, hour: firstHour };
  for (const [key, count] of orders) {
    if (count === most)
      busiest = { weekday: Math.floor(key / 24), hour: key % 24 };
  }
  const today = weekdayAndHour(clock.dayStart, clock.timeZone).weekday;
  const nowHour = weekdayAndHour(Date.now(), clock.timeZone).hour;
  const perWeek = Math.round((most / WEEKS) * 10) / 10;
  return (
    <ChartCard
      title={text.title}
      line={
        quiet ? (
          text.noOrders(WEEKS)
        ) : (
          <>
            {text.busiest(
              weekdayName(busiest.weekday, "long"),
              hourName(busiest.hour),
              perWeek,
              WEEKS,
            )}
            {before.value.truncated ? text.truncated : null}
          </>
        )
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
        label={text.chartLabel}
      />
    </ChartCard>
  );
}
