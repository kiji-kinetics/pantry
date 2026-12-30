import React from "react";

import { dayAfter, useLatestRead } from "@kiji-kinetics/ui/index";
import { ChartCard, MixChart, type MixPart } from "@kiji-kinetics/ui/charts";
import { useMessages } from "@kiji-kinetics/ui/language";
import type { OrderTimesWindow } from "@kiji-kinetics/control-api";
import { readOrderTimes } from "../orders/requests";
import { waitForDay } from "./shop-today-read";
import { TODAY_MESSAGES } from "./today-messages";
import { useTodayShopClock } from "./today-sales";

const REFRESH_MS = 5 * 60_000;
const SHOWN_PRODUCTS = 11;

export function TodayProductMix(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const clock = useTodayShopClock();
  const read = React.useCallback(
    (signal: AbortSignal) =>
      clock === null
        ? waitForDay<OrderTimesWindow>(signal)
        : readOrderTimes(
            organisationId,
            {
              from: clock.dayStart,
              to: dayAfter(clock.dayStart, 1, clock.timeZone),
            },
            signal,
          ),
    [organisationId, clock],
  );
  const { read: loaded } = useLatestRead(read, {
    everyMs: REFRESH_MS,
    pauseWhenHidden: true,
  });
  const messages = useMessages(TODAY_MESSAGES);
  const text = messages.mix;
  if (loaded.kind === "loading")
    return <ChartCard title={text.title} line={messages.loading} />;
  if (loaded.kind === "failed")
    return <ChartCard title={text.title} line={text.failed} />;
  const sold = new Map<string, number>();
  let orders = 0;
  for (const order of loaded.value.orders) {
    if (order.stage === "cancelled") continue;
    orders += 1;
    for (const line of order.lines) {
      const title = line.title ?? text.other;
      sold.set(title, (sold.get(title) ?? 0) + line.quantity);
    }
  }
  const ranked = [...sold].sort(
    ([leftTitle, left], [rightTitle, right]) =>
      right - left || leftTitle.localeCompare(rightTitle),
  );
  const top = ranked[0];
  if (top === undefined)
    return (
      <ChartCard
        title={text.title}
        line={text.nothing}
        oldSince={loaded.oldSince}
      >
        <MixChart height={200} parts={[]} label={text.chartLabel} />
      </ChartCard>
    );
  const total = ranked.reduce((sum, [, count]) => sum + count, 0);
  const rest = ranked
    .slice(SHOWN_PRODUCTS)
    .reduce((sum, [, count]) => sum + count, 0);
  const parts: MixPart[] = ranked
    .slice(0, SHOWN_PRODUCTS)
    .map(([label, value]) => ({ label, value, text: text.sold(value) }));
  if (rest > 0)
    parts.push({
      label: text.otherProducts,
      value: rest,
      text: text.sold(rest),
    });
  return (
    <ChartCard
      title={text.title}
      line={
        <>
          {text.summary(total, orders, top[0], top[1])}
          {loaded.value.truncated ? text.truncated : null}
        </>
      }
      oldSince={loaded.oldSince}
    >
      <MixChart height={200} parts={parts} label={text.chartLabel} />
    </ChartCard>
  );
}
