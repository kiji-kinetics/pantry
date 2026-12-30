import { Type, type Static } from "typebox";

import {
  StrictObject,
  literalUnion,
  recordParser,
} from "@kiji-kinetics/contract-schema";
import {
  ledgerBusinessStart,
  ledgerDateSchema,
  ledgerLastDay,
  ledgerMonthSchema,
  ledgerNextMonth,
  type LedgerBooksForm,
  type LedgerBusinessYear,
} from "@kiji-kinetics/ledger-contracts";

import { JP_TAX_RULES_2026 } from "./tax-rules-jp-2026.ts";
import { taxRuleOn } from "./tax-rules.ts";

export const BOOKS_TAX_DATES = [
  "blue_return_application",
  "director_pay_change",
  "director_pay_notice",
  "consumption_method_choice",
  "corporate_return",
  "consumption_return",
  "local_return",
  "income_return",
  "sole_consumption_return",
  "withholding_first_half",
  "withholding_second_half",
  "depreciable_assets_return",
] as const;
type BooksTaxDateCode = (typeof BOOKS_TAX_DATES)[number];

const DATE_RULES: Readonly<Record<BooksTaxDateCode, string>> = {
  blue_return_application: "corporate.blue_return.application_months",
  director_pay_change: "corporate.director_pay.change_window_months",
  director_pay_notice: "corporate.director_pay.notice_months_after_year_start",
  consumption_method_choice: "consumption.simplified.lock_years",
  corporate_return: "corporate.return.due_months",
  consumption_return: "consumption.return.due_months",
  local_return: "local.return.due_months",
  income_return: "income.return.due_day",
  sole_consumption_return: "consumption.return.sole_due_day",
  withholding_first_half: "withholding.half_year.first_due_day",
  withholding_second_half: "withholding.half_year.second_due_day",
  depreciable_assets_return: "local.depreciable_assets.return_due_day",
};

const booksTaxDateSchema = StrictObject({
  code: literalUnion(BOOKS_TAX_DATES),
  date: ledgerDateSchema,
  year: Type.Union([ledgerMonthSchema, Type.Null()]),
  effect: Type.Union([Type.Integer(), Type.Null()]),
  ruleKey: Type.String(),
});
export type BooksTaxDate = Static<typeof booksTaxDateSchema>;

const booksTaxDatesViewSchema = StrictObject({
  today: ledgerDateSchema,
  dates: Type.Array(booksTaxDateSchema),
});
export type BooksTaxDatesView = Static<typeof booksTaxDatesViewSchema>;
export const parseBooksTaxDatesView = recordParser(
  booksTaxDatesViewSchema,
  "books.tax_dates",
);

function monthAfter(month: string, count: number): string {
  let next = month;
  for (let step = 0; step < count; step += 1) next = ledgerNextMonth(next);
  return next;
}

function onWeekday(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  const weekday = day.getUTCDay();
  if (weekday === 6) day.setUTCDate(day.getUTCDate() + 2);
  if (weekday === 0) day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

type DateFacts = Readonly<{
  form: LedgerBooksForm;
  exempt: boolean;
  firstMonth: string;
  current: LedgerBusinessYear;
  previous: LedgerBusinessYear | null;
  today: string;
  methodEffect: number | null;
}>;

export function booksTaxDates(facts: DateFacts): BooksTaxDate[] {
  const { form, current, previous, today } = facts;
  const dates: BooksTaxDate[] = [];
  const value = (code: BooksTaxDateCode, date: string): number | undefined => {
    const row = taxRuleOn(JP_TAX_RULES_2026, DATE_RULES[code], date);
    return row !== undefined && row.forms.includes(form)
      ? row.value
      : undefined;
  };
  const add = (
    code: BooksTaxDateCode,
    date: string,
    year: string | null,
    effect: number | null = null,
  ): void => {
    dates.push({
      code,
      date: onWeekday(date),
      year,
      effect,
      ruleKey: DATE_RULES[code],
    });
  };
  const monthsFrom = (
    code: BooksTaxDateCode,
    ruleDate: string,
    month: string,
    year: string,
  ): void => {
    const months = value(code, ruleDate);
    if (months !== undefined)
      add(code, ledgerLastDay(monthAfter(month, months - 1)), year);
  };
  const dayOfYear = (code: BooksTaxDateCode): void => {
    for (const offset of [0, 1]) {
      const calendarYear = Number(today.slice(0, 4)) + offset;
      const monthDay = value(code, `${calendarYear}-01-01`);
      if (monthDay === undefined) continue;
      const month = String(Math.floor(monthDay / 100)).padStart(2, "0");
      const day = String(monthDay % 100).padStart(2, "0");
      add(code, `${calendarYear}-${month}-${day}`, null);
    }
  };
  const start = ledgerBusinessStart(current);
  const yearStart = `${start}-01`;
  if (form === "company") {
    if (start === facts.firstMonth) {
      const months = value("blue_return_application", yearStart);
      if (months !== undefined) {
        const byMonths = ledgerLastDay(monthAfter(start, months - 1));
        const yearEnd = new Date(
          `${ledgerLastDay(current.lastMonth)}T00:00:00Z`,
        );
        yearEnd.setUTCDate(yearEnd.getUTCDate() - 1);
        const beforeYearEnd = yearEnd.toISOString().slice(0, 10);
        add(
          "blue_return_application",
          byMonths < beforeYearEnd ? byMonths : beforeYearEnd,
          current.year,
        );
      }
    }
    monthsFrom("director_pay_change", yearStart, start, current.year);
    monthsFrom("director_pay_notice", yearStart, start, current.year);
    if (previous !== null) {
      const after = ledgerNextMonth(previous.lastMonth);
      const yearEnd = ledgerLastDay(previous.lastMonth);
      monthsFrom("corporate_return", yearEnd, after, previous.year);
      monthsFrom("local_return", yearEnd, after, previous.year);
      if (!facts.exempt)
        monthsFrom("consumption_return", yearEnd, after, previous.year);
    }
  } else {
    dayOfYear("income_return");
    if (!facts.exempt) dayOfYear("sole_consumption_return");
  }
  add(
    "consumption_method_choice",
    ledgerLastDay(current.lastMonth),
    current.year,
    facts.methodEffect,
  );
  dayOfYear("withholding_first_half");
  dayOfYear("withholding_second_half");
  dayOfYear("depreciable_assets_return");
  return dates
    .filter((each) => each.date >= today)
    .sort(
      (left, right) =>
        left.date.localeCompare(right.date) ||
        BOOKS_TAX_DATES.indexOf(left.code) -
          BOOKS_TAX_DATES.indexOf(right.code),
    )
    .slice(0, 12);
}
