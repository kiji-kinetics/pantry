import React from "react";
import type { SalesTimeline } from "@kiji-kinetics/control-api";
import {
  browserTimeZone,
  dayAfter,
  useDayStart,
  useLatestRead,
} from "@kiji-kinetics/ui/index";
import { readSalesTimeline } from "../orders/requests";
import type { ShopClock } from "./sales-day";

type Read = ReturnType<typeof useLatestRead<SalesTimeline>>["read"];

export function waitForDay<T>(signal: AbortSignal): Promise<T> {
  return new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
  });
}

export type ShopToday = Readonly<{
  clock: ShopClock;
  today: Read;
  settled: boolean;
}>;

export function useShopTodaySales(
  organisationId: string,
  options: Parameters<typeof useLatestRead>[1] = {},
): ShopToday {
  const [timeZone, setTimeZone] = React.useState<string | null>(null);
  const dayStart = useDayStart(timeZone);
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
