import type {
  BakePlanPaidOff,
  BakePlanReason,
  BakePlanRow,
} from "@kiji-kinetics/kitchen-control-api";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { portalLocale } from "@kiji-kinetics/ui/language-state";

import type { BakesText } from "./bakes-messages";

/*
 * The words of the bake plan (Plan 106 phase 2) in the Portal's language,
 * from the structured fields of the plan. The plan's `reasonText` is English
 * for the receipt and the agent; the page words each reason itself.
 */

type PlanText = BakesText["plan"];

/** The same weekdays with sales that the rule needs (`FEWEST_DAYS` of bake-plan.ts). */
const FEWEST_DAYS = 3;

/** 1 November 2026 is a Sunday: weekday 0. */
const A_SUNDAY = Date.UTC(2026, 10, 1);
const DAY_MS = 86_400_000;

/** The name of a weekday, 0 for Sunday: "Saturday", "土曜日". */
export function weekdayName(weekday: number): string {
  return new Intl.DateTimeFormat(portalLocale(), {
    weekday: "long",
    timeZone: "UTC",
  }).format(A_SUNDAY + weekday * DAY_MS);
}

/**
 * A local date `YYYY-MM-DD` in words: `long` is "Saturday, December 7",
 * `short` is "Dec 7".
 */
export function dateWords(date: string, style: "long" | "short"): string {
  return new Intl.DateTimeFormat(portalLocale(), {
    ...(style === "long"
      ? { weekday: "long", month: "long" }
      : { month: "short" }),
    day: "numeric",
    timeZone: "UTC",
  }).format(Date.parse(`${date}T12:00:00Z`));
}

/** The local date of today on this screen, `YYYY-MM-DD`. */
export function localToday(): string {
  return new Intl.DateTimeFormat("en-CA").format(Date.now());
}

/** `HH:MM` of a minute from 00:00. */
export function clockOfMinute(minute: number): string {
  const whole = ((minute % 1440) + 1440) % 1440;
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(
    whole % 60,
  ).padStart(2, "0")}`;
}

/** "A, B and C" in the Portal's language. */
export function listWords(items: readonly string[]): string {
  return new Intl.ListFormat(portalLocale(), { type: "conjunction" }).format(
    items,
  );
}

/** The level, or the level → the suggested level or price. */
export function changeWords(row: BakePlanRow): string {
  const suggestion = row.suggestion;
  if (suggestion === null) return String(row.levelPieces);
  if (suggestion.kind === "level")
    return `${suggestion.fromPieces} → ${suggestion.toPieces}`;
  const { action } = suggestion;
  return `${formatMoneyMinor(action.fromMinor, action.currency)} → ${formatMoneyMinor(
    action.toMinor,
    action.currency,
  )}`;
}

/** The last same weekdays of a product as one short line. */
export function stateWords(
  state: BakePlanRow["state"],
  text: PlanText,
): string {
  switch (state.kind) {
    case "sold_out":
      return text.state.soldOut(state.lastAt, state.days, state.of);
    case "on_target":
      return text.state.onTarget(state.lastAt);
    case "left_over":
      return text.state.leftOver(state.pieces, state.days, state.of);
    case "steady":
      return text.state.steady;
    case "needs_days":
      return text.state.needsDays(FEWEST_DAYS, state.days);
    case "needs_cost":
      return text.state.needsCost;
  }
}

/** One reason of a suggestion; `weekday` names the day of the plan. */
export function reasonWords(
  reason: BakePlanReason,
  weekday: string,
  text: PlanText,
): string {
  const words = text.reason;
  switch (reason.kind) {
    case "sold_out": {
      const line = words.soldOut(
        listWords(reason.times),
        reason.days,
        reason.of,
        weekday,
      );
      return reason.asks === 0
        ? line
        : text.sentences([line, words.asks(reason.asks)]);
    }
    case "left_over":
      return words.leftOver(
        reason.fewest,
        reason.most,
        reason.days,
        reason.of,
        weekday,
      );
    case "nothing_left":
      return words.nothingLeft;
    case "no_sell_out":
      return words.noSellOut;
    case "at_limit":
      return words.atLimit(reason.limitPieces);
    case "curve":
      return reason.curve === "product" ? words.productCurve : words.shopCurve;
    case "keeps":
      return words.keeps(reason.days);
    case "oven":
      return words.oven(
        reason.ovenName,
        reason.beforePercent,
        reason.afterPercent,
        reason.window.from,
        reason.window.to,
      );
  }
}

/** The two values of a step: pieces, or a price in money. */
function stepValues(
  step: BakePlanPaidOff,
  currency: string,
): readonly [string, string] {
  return step.kind === "price"
    ? [
        formatMoneyMinor(step.fromValue, currency),
        formatMoneyMinor(step.toValue, currency),
      ]
    : [String(step.fromValue), String(step.toValue)];
}

/**
 * D7, the line below the list: the newest accepted step, what its newest
 * day earned, and the sum of every step since the first one.
 */
export function paidOffLine(
  latest: BakePlanPaidOff,
  total: Readonly<{ since: string | null; gainMinor: number }>,
  currency: string,
  text: PlanText,
): string {
  const words = text.paidOff;
  const weekday = weekdayName(latest.weekday);
  const [from, to] = stepValues(latest, currency);
  const lines = [
    latest.kind === "price"
      ? words.price(latest.productName, from, to, weekday)
      : words.level(
          latest.productName,
          latest.fromValue,
          latest.toValue,
          weekday,
        ),
  ];
  const [newest] = latest.days;
  if (newest !== undefined)
    lines.push(
      words.day(
        dateWords(newest.date, "short"),
        newest.soldPieces,
        newest.soldOutAt,
        latest.soldOutBefore,
        formatMoneyMinor(newest.gainMinor, currency),
      ),
    );
  if (total.since !== null)
    lines.push(
      words.since(
        dateWords(total.since, "short"),
        formatMoneyMinor(total.gainMinor, currency),
      ),
    );
  return text.sentences(lines);
}

/** D7, one line of the drawer for each accepted step of a product. */
export function stepLine(
  step: BakePlanPaidOff,
  currency: string,
  text: PlanText,
): string {
  const [from, to] = stepValues(step, currency);
  const weekday = weekdayName(step.weekday);
  const date = dateWords(step.firstDate, "short");
  return step.days.length === 0
    ? text.paidOff.noDays(weekday, from, to, date)
    : text.paidOff.step(
        weekday,
        from,
        to,
        date,
        step.days.length,
        formatMoneyMinor(step.gainMinor, currency),
      );
}
