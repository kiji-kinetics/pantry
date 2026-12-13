import React from "react";
import type { SalesTimeline } from "@kiji-kinetics/control-api";
import {
  browserTimeZone,
  dayAfter,
  startOfDay,
  useLatestRead,
} from "@kiji-kinetics/ui/index";
import { readSalesTimeline } from "../orders/requests";
import type { ShopClock } from "./sales-day";

/*
 * The sales timeline of the shop's today (Plan 110 phase 2). The shop's day
 * starts at midnight in the zone of the shop hours, as the day close and the
 * books count it. The first read takes the browser's day. When its answer
 * names a shop zone on another clock, the day moves to that zone and the read
 * runs again; only that case costs a second read. A shop with no hours keeps
 * the browser's day.
 */

type Read = ReturnType<typeof useLatestRead<SalesTimeline>>["read"];

/** A read that waits until its signal ends: the read of a day not yet known. */
export function waitForDay<T>(signal: AbortSignal): Promise<T> {
  return new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
  });
}

export type ShopToday = Readonly<{
  clock: ShopClock;
  /** `loading` until an answer is of the shop's day. */
  today: Read;
  /** True when the clock is the shop's, or no answer can name it. */
  settled: boolean;
}>;

export function useShopTodaySales(
  organisationId: string,
  options: Parameters<typeof useLatestRead>[1] = {},
): ShopToday {
  const [timeZone, setTimeZone] = React.useState<string | null>(null);
  // The day of the page. A page that stays open past midnight keeps its day
  // until the person opens it again.
  const dayStart = React.useMemo(
    () => startOfDay(Date.now(), timeZone),
    [timeZone],
  );
  const readToday = React.useCallback(
    (signal: AbortSignal) =>
      readSalesTimeline(
        organisationId,
        { from: dayStart, to: dayAfter(dayStart, 1, timeZone) },
        signal,
      ),
    [organisationId, dayStart, timeZone],
  );
  const { read } = useLatestRead(readToday, options);
  const shopZone = read.kind === "ready" ? read.value.timeZone : null;
  const moves =
    shopZone !== null && shopZone !== (timeZone ?? browserTimeZone());
  React.useEffect(() => {
    if (moves) setTimeZone(shopZone);
  }, [moves, shopZone]);
  const clock = React.useMemo(
    () => ({ dayStart, timeZone }),
    [dayStart, timeZone],
  );
  return {
    clock,
    today: moves ? { kind: "loading" } : read,
    settled: read.kind !== "loading" && !moves,
  };
}
