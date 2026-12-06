import React from "react";

import { startOfDay, useLatestRead } from "@kiji-kinetics/ui/index";
import { ChartCard, MixChart, type MixPart } from "@kiji-kinetics/ui/charts";
import { useMessages } from "@kiji-kinetics/ui/language";
import { readOrderTimes } from "../orders/requests";
import { TODAY_MESSAGES } from "./today-messages";

/**
 * The "What sold today" card of the Today page: the pieces that the shop sold
 * today, as one tile for each product with the size of its pieces. It counts
 * the lines of the orders of the day that are not cancelled, from the read of
 * the Orders page; that read returns the 200 newest orders at most, and the
 * card says so when the day has more.
 *
 * The card reads again each five minutes while the page is on screen.
 */

const REFRESH_MS = 5 * 60_000;
/** The card shows this many products; the others are one tile. */
const SHOWN_PRODUCTS = 11;

export function TodayProductMix(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const dayStart = React.useMemo(() => startOfDay(Date.now()), []);
  const read = React.useCallback(
    (signal: AbortSignal) => {
      const end = new Date(dayStart);
      end.setDate(end.getDate() + 1);
      return readOrderTimes(
        organisationId,
        { from: dayStart, to: end.getTime() },
        signal,
      );
    },
    [organisationId, dayStart],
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
    return <ChartCard title={text.title} line={text.nothing} />;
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
    >
      <MixChart height={200} parts={parts} label={text.chartLabel} />
    </ChartCard>
  );
}
