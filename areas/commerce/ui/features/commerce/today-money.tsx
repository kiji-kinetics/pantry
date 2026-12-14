import React from "react";
import type { BankPayoutsWindow } from "@kiji-kinetics/control-api";
import {
  calculateBakeryCostsAndMargins,
  parseCostsOverview,
} from "@kiji-kinetics/kitchen-control-api";

import {
  ButtonLink,
  calendarDay,
  dayAfter,
  useLatestRead,
} from "@kiji-kinetics/ui/index";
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
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import {
  PAYOUT_PROVIDER_NAMES,
  readBankPayouts,
} from "../bank-payouts/requests";
import { readCommerceCosts } from "./requests";
import type { ShopClock } from "./sales-day";
import { waitForDay } from "./shop-today-read";
import { TODAY_MESSAGES, type TodayText } from "./today-messages";
import { useTodayShopClock } from "./today-sales";

/**
 * The "Money" card of the Today page: where the sales go, and what arrives
 * in the bank.
 *
 * The first part is the plan of Costs & margins: of the planned sales of a
 * day, the share of ingredients, of packaging, of waste, of fees and tax, and
 * the margin that is left. It is the same calculation as the Costs & margins
 * page, with no workbook open.
 *
 * The second part is the payouts of Square that arrive today and in the six
 * days after.
 *
 * Each part reads one time when the page opens. A part whose read fails says
 * so, and the other part stays.
 */

const DAYS = 7;

type PlanPart = keyof TodayText["money"]["parts"];

/** The planned sales of a day, and the minor units of each part of them. */
type MarginPlan = Readonly<{
  marginPercent: number;
  sales: number;
  parts: Readonly<Record<PlanPart, number>>;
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
  const feesAndTax = Math.max(
    0,
    sales - margin - ingredients - packaging - waste,
  );
  return {
    marginPercent: Math.round(summary.netMarginPct),
    sales,
    parts: { ingredients, packaging, waste, feesAndTax, margin },
  };
}

/** The parts in the order of the bar. */
const PLAN_PARTS: readonly PlanPart[] = [
  "ingredients",
  "packaging",
  "waste",
  "feesAndTax",
  "margin",
];

/** The bar of the plan; the margin is the part that the bar is about. */
function shareParts(
  plan: MarginPlan,
  text: TodayText["money"],
): readonly SharePart[] {
  return PLAN_PARTS.map((part) => ({
    label: text.parts[part],
    value: plan.parts[part],
    text: `${Math.round((plan.parts[part] / plan.sales) * 100)}%`,
    accent: part === "margin",
  }));
}

type Arrivals = Readonly<{
  days: readonly DayBar[];
  totalMinor: number;
  currency: string | null;
}>;

/** The money that arrives on each of the next days of the shop, from the payouts. */
function arrivals(window: BankPayoutsWindow, clock: ShopClock): Arrivals {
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
  const weekday = new Intl.DateTimeFormat(portalLocale(), {
    weekday: "short",
    ...(clock.timeZone === null ? {} : { timeZone: clock.timeZone }),
  });
  let totalMinor = 0;
  const days: DayBar[] = [];
  for (let index = 0; index < DAYS; index += 1) {
    const at = dayAfter(clock.dayStart, index, clock.timeZone);
    const amount = Math.max(0, byDay.get(calendarDay(at, clock.timeZone)) ?? 0);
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

function payoutWords(
  window: BankPayoutsWindow,
  found: Arrivals,
  text: TodayText["money"],
): string {
  if (window.sources.length === 0) return text.noProvider;
  const unread = window.sources.filter((source) => source.state !== "read");
  const problem =
    unread.length === 0
      ? ""
      : text.unread(
          unread.map((source) => PAYOUT_PROVIDER_NAMES[source.provider]),
        );
  return found.currency === null || found.totalMinor === 0
    ? `${text.noPayout(DAYS)}${problem}`
    : `${text.arrives(formatMoneyMinor(found.totalMinor, found.currency), DAYS)}${problem}`;
}

export function TodayMoney(
  props: Readonly<{ organisationId: string; costsHref: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const clock = useTodayShopClock();
  const readMargin = React.useCallback(
    () => readMarginPlan(organisationId),
    [organisationId],
  );
  const readPayouts = React.useCallback(
    (signal: AbortSignal) =>
      clock === null
        ? waitForDay<BankPayoutsWindow>(signal)
        : readBankPayouts(
            organisationId,
            {
              from: calendarDay(clock.dayStart, clock.timeZone),
              to: calendarDay(
                dayAfter(clock.dayStart, DAYS, clock.timeZone),
                clock.timeZone,
              ),
            },
            signal,
          ),
    [organisationId, clock],
  );
  const { read: margin } = useLatestRead(readMargin);
  const { read: payouts } = useLatestRead(readPayouts);
  const messages = useMessages(TODAY_MESSAGES);
  const text = messages.money;
  const costsName = workspacePageText("costs", useLanguage()).title;
  const found =
    payouts.kind === "ready" && clock !== null
      ? arrivals(payouts.value, clock)
      : null;
  return (
    <ChartCard
      title={text.title}
      line={marginLine(
        margin,
        messages,
        <ButtonLink variant="link" to={props.costsHref}>
          {costsName}
        </ButtonLink>,
      )}
    >
      {margin.kind === "ready" && margin.value !== null ? (
        <ShareBar
          parts={shareParts(margin.value, text)}
          label={text.planLabel}
        />
      ) : null}
      <ChartLine>
        {payouts.kind === "loading"
          ? messages.loading
          : payouts.kind === "failed" || found === null
            ? text.payoutsFailed
            : payoutWords(payouts.value, found, text)}
      </ChartLine>
      {found === null || payouts.kind !== "ready" ? null : payouts.value.sources
          .length === 0 ? null : (
        <DayBars days={found.days} label={text.payoutsLabel} />
      )}
    </ChartCard>
  );
}

function marginLine(
  margin: ReturnType<typeof useLatestRead<MarginPlan | null>>["read"],
  messages: TodayText,
  costs: React.ReactNode,
): React.ReactNode {
  if (margin.kind === "loading") return messages.loading;
  if (margin.kind === "failed") return messages.money.marginFailed;
  return (
    <>
      {margin.value === null
        ? messages.money.noPlan
        : messages.money.marginIs(margin.value.marginPercent)}{" "}
      {costs}
    </>
  );
}
