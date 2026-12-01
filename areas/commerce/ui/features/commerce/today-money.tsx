import React from "react";
import type { BankPayoutsWindow } from "@kiji-kinetics/control-api";
import {
  calculateBakeryCostsAndMargins,
  parseCostsOverview,
} from "@kiji-kinetics/kitchen-control-api";

import { ButtonLink, startOfDay, useLatestRead } from "@kiji-kinetics/ui/index";
import {
  ChartCard,
  ChartLine,
  DayBars,
  ShareBar,
  type DayBar,
  type SharePart,
} from "@kiji-kinetics/ui/charts";
import {
  formatMoneyMinor,
  formatMoneyMinorCompact,
} from "@kiji-kinetics/ui/formatting";
import {
  PAYOUT_PROVIDER_NAMES,
  localDay,
  readBankPayouts,
} from "../bank-payouts/requests";
import { readCommerceCosts } from "./requests";

/**
 * The "Money" card of the Today page: where the sales go, and what arrives
 * in the bank.
 *
 * The first part is the plan of Costs & margins: of the planned sales of a
 * day, the share of ingredients, of packaging, of waste, of fees and tax, and
 * the margin that is left. It is the same calculation as the Costs & margins
 * page, with no workbook open.
 *
 * The second part is the payouts of Stripe and Square that arrive today and
 * in the six days after.
 *
 * Each part reads one time when the page opens. A part whose read fails says
 * so, and the other part stays.
 */

const DAYS = 7;

type MarginPlan = Readonly<{
  marginPercent: number;
  parts: readonly SharePart[];
}>;

async function readMarginPlan(
  organisationId: string,
): Promise<MarginPlan | null> {
  const overview = parseCostsOverview(await readCommerceCosts(organisationId));
  const { summary } = calculateBakeryCostsAndMargins({ overview });
  const sales = summary.dailyGrossRevenueMinor;
  if (sales <= 0) return null;
  const margin = Math.max(0, summary.dailyNetContributionMinor);
  const ingredients = Math.max(0, summary.dailyIngredientSpendMinor);
  const packaging = Math.max(0, summary.dailyPackagingSpendMinor);
  const waste = Math.max(0, summary.dailyWasteSpendMinor);
  // What is left of the sales is the fees of the channels and the tax.
  const other = Math.max(0, sales - margin - ingredients - packaging - waste);
  const part = (label: string, value: number, accent = false): SharePart => ({
    label,
    value,
    text: `${Math.round((value / sales) * 100)}%`,
    accent,
  });
  return {
    marginPercent: Math.round(summary.netMarginPct),
    parts: [
      part("Ingredients", ingredients),
      part("Packaging", packaging),
      part("Waste", waste),
      part("Fees and tax", other),
      part("Margin", margin, true),
    ],
  };
}

function dayAfter(dayStart: number, days: number): number {
  const date = new Date(dayStart);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

type Arrivals = Readonly<{
  days: readonly DayBar[];
  totalMinor: number;
  currency: string | null;
}>;

/** The money that arrives on each of the next days, from the payouts. */
function arrivals(window: BankPayoutsWindow, dayStart: number): Arrivals {
  const byDay = new Map<string, number>();
  let currency: string | null = null;
  for (const payout of window.payouts) {
    if (payout.status !== "on_its_way" && payout.status !== "arrived") continue;
    currency ??= payout.amount.currency;
    if (payout.amount.currency !== currency) continue;
    byDay.set(
      payout.arrivalDate,
      (byDay.get(payout.arrivalDate) ?? 0) + payout.amount.amountMinor,
    );
  }
  const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" });
  let totalMinor = 0;
  const days: DayBar[] = [];
  for (let index = 0; index < DAYS; index += 1) {
    const at = dayAfter(dayStart, index);
    const amount = Math.max(0, byDay.get(localDay(at)) ?? 0);
    totalMinor += amount;
    days.push({
      day: weekday.format(new Date(at)),
      value: amount,
      text:
        amount === 0 || currency === null
          ? null
          : formatMoneyMinorCompact(amount, currency),
      today: index === 0,
    });
  }
  return { days, totalMinor, currency };
}

function payoutWords(window: BankPayoutsWindow, found: Arrivals): string {
  if (window.sources.length === 0) return "No payment provider is connected.";
  const unread = window.sources.filter((source) => source.state !== "read");
  const problem =
    unread.length === 0
      ? ""
      : ` The payouts of ${unread.map((source) => PAYOUT_PROVIDER_NAMES[source.provider]).join(" and ")} could not be read.`;
  return found.currency === null || found.totalMinor === 0
    ? `No payout arrives in the bank in the next ${DAYS} days.${problem}`
    : `${formatMoneyMinor(found.totalMinor, found.currency)} arrives in the bank in the next ${DAYS} days.${problem}`;
}

export function TodayMoney(
  props: Readonly<{ organisationId: string; costsHref: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const dayStart = React.useMemo(() => startOfDay(Date.now()), []);
  const readMargin = React.useCallback(
    () => readMarginPlan(organisationId),
    [organisationId],
  );
  const readPayouts = React.useCallback(
    (signal: AbortSignal) =>
      readBankPayouts(
        organisationId,
        { from: localDay(dayStart), to: localDay(dayAfter(dayStart, DAYS)) },
        signal,
      ),
    [organisationId, dayStart],
  );
  const { read: margin } = useLatestRead(readMargin);
  const { read: payouts } = useLatestRead(readPayouts);
  const found =
    payouts.kind === "ready" ? arrivals(payouts.value, dayStart) : null;
  return (
    <ChartCard title="Money" line={marginLine(margin, props.costsHref)}>
      {margin.kind === "ready" && margin.value !== null ? (
        <ShareBar
          parts={margin.value.parts}
          label="The parts of the planned sales"
        />
      ) : null}
      <ChartLine>
        {payouts.kind === "loading"
          ? "Loading…"
          : payouts.kind === "failed" || found === null
            ? "The payouts could not be read."
            : payoutWords(payouts.value, found)}
      </ChartLine>
      {found === null || payouts.kind !== "ready" ? null : payouts.value.sources
          .length === 0 ? null : (
        <DayBars days={found.days} label="Payouts for each day" />
      )}
    </ChartCard>
  );
}

function marginLine(
  margin: ReturnType<typeof useLatestRead<MarginPlan | null>>["read"],
  costsHref: string,
): React.ReactNode {
  if (margin.kind === "loading") return "Loading…";
  if (margin.kind === "failed") return "The margin could not be read.";
  const costs = (
    <ButtonLink variant="link" to={costsHref}>
      Costs &amp; margins
    </ButtonLink>
  );
  return margin.value === null ? (
    <>No product has a price and a cost yet. {costs}</>
  ) : (
    <>
      The margin is {margin.value.marginPercent}% of the planned sales. {costs}
    </>
  );
}
