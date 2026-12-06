import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { Sparkline } from "@kiji-kinetics/ui/charts";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { startOfDay, useLatestRead } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import {
  dayAfter,
  salesOfDay,
  type SalesDay,
} from "./features/commerce/sales-day";
import { TODAY_MESSAGES } from "./features/commerce/today-messages";
import { readSalesTimeline } from "./features/orders/requests";
import "./sales-glance.css";

/*
 * What a shop sold today, for the line of each shop on the Organisations
 * page: the figure of the "Sales today" card of Today, with a small line of
 * the day. This file is a public part of the Commerce area (`contracts` in
 * scripts/layers.json): the Portal surface shows it.
 */

const MESSAGES = defineMessages({
  en: { noSaleToday: "No sales yet today" },
  ja: { noSaleToday: "今日はまだ売上がありません" },
});

/**
 * Reads the sales of today one time and shows them. A person who may not
 * read the sales sees nothing.
 */
export function SalesGlance(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const dayStart = React.useMemo(() => startOfDay(Date.now()), []);
  const { read } = useLatestRead(
    React.useCallback(
      (signal: AbortSignal) =>
        readSalesTimeline(
          organisationId,
          { from: dayStart, to: dayAfter(dayStart, 1) },
          signal,
        ),
      [organisationId, dayStart],
    ),
  );
  return read.kind === "ready" ? (
    <SalesFact sales={salesOfDay(read.value, read.readAt, dayStart, [])} />
  ) : null;
}

/** The fact itself, from sales that are already read; null for no sale. */
export function SalesFact(
  props: Readonly<{ sales: SalesDay | null }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const today = useMessages(TODAY_MESSAGES);
  const { sales } = props;
  if (sales === null) return <span>{messages.noSaleToday}</span>;
  return (
    <span className="sales-glance">
      {today.sales.soFar(
        formatMoneyMinor(sales.pace.total, sales.currency),
        sales.orders,
      )}
      <Sparkline
        width={56}
        height={18}
        points={sales.pace.current}
        tone="muted"
      />
    </span>
  );
}
