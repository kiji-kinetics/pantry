import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { Sparkline } from "@kiji-kinetics/ui/charts";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { useMessages } from "@kiji-kinetics/ui/language";

import { salesOfDay, type SalesDay } from "./features/commerce/sales-day";
import { useShopTodaySales } from "./features/commerce/shop-today-read";
import { TODAY_MESSAGES } from "./features/commerce/today-messages";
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
 * Reads the sales of the shop's today one time (two when the shop's zone is
 * not the browser's), and again when a new day starts, and shows them. A person who may not read the sales
 * sees nothing.
 */
export function SalesGlance(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { clock, today } = useShopTodaySales(props.organisationId);
  return today.kind === "ready" ? (
    <SalesFact sales={salesOfDay(today.value, today.readAt, clock, [])} />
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
