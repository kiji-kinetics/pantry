// The list of dates of the Books page (Plan 113, design 3). The choices that
// change tax have fixed dates, and so have the returns. This file gives the
// next ones from the calendar of the books and the rule table: each count of
// months and each day of a year is a row there, with its source. The list is
// calculated on read; it sends no message and stores nothing. A date that
// has passed is not in the list.
import { Type, type Static } from "typebox";

import {
  StrictObject,
  literalUnion,
  recordParser,
} from "@kiji-kinetics/contract-schema";
import {
  ledgerDateSchema,
  ledgerLastDay,
  ledgerMonthSchema,
  ledgerNextMonth,
  type LedgerBooksForm,
  type LedgerBusinessYear,
} from "@kiji-kinetics/ledger-contracts";

import { JP_TAX_RULES_2026 } from "./tax-rules-jp-2026.ts";
import { taxRuleOn } from "./tax-rules.ts";

/** The dates of the list; each has its row of the rule table. */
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

/** The row of the rule table that gives each date. */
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

/**
 * One date of the list. `year` is the business year that it belongs to, or
 * null for a date of the calendar year. `effect` is the yen that the choice
 * moves in the shop's books, where the books give a number; a negative
 * number is less tax.
 */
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
  /** The dates from today on, the next one first. */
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

/**
 * A due date on a Saturday or a Sunday moves to the Monday after it
 * (国税通則法 第10条第2項). A public holiday also moves it; the list does
 * not know the holidays.
 */
function onWeekday(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  const weekday = day.getUTCDay();
  if (weekday === 6) day.setUTCDate(day.getUTCDate() + 2);
  if (weekday === 0) day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

type DateFacts = Readonly<{
  form: LedgerBooksForm;
  /** True when the shop pays no consumption tax: it has no return. */
  exempt: boolean;
  /** The first month of the books: the start of a new company. */
  firstMonth: string;
  /** The business year of today, and the year before it when the books have one. */
  current: LedgerBusinessYear;
  previous: LedgerBusinessYear | null;
  today: string;
  /**
   * The yen that the other method of the consumption tax would move in the
   * books of this year so far, or null: the effect of the choice.
   */
  methodEffect: number | null;
}>;

/**
 * The dates from today on, the next one first. A count of months runs from
 * the first day of a period, so its last day is the last day of a month: two
 * months after a year end of 31 March is 31 May.
 */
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
  /** A date that is `months` months from the first day of `month`. */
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
  /** A day of each calendar year, such as 15 March: this year and the next. */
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
  const yearStart = `${current.firstMonth}-01`;
  if (form === "company") {
    // The first year of the books: the application comes three months from
    // the start, or on the day before the first year end when that is
    // earlier.
    if (current.firstMonth === facts.firstMonth) {
      const months = value("blue_return_application", yearStart);
      if (months !== undefined) {
        const byMonths = ledgerLastDay(
          monthAfter(current.firstMonth, months - 1),
        );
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
    monthsFrom(
      "director_pay_change",
      yearStart,
      current.firstMonth,
      current.year,
    );
    monthsFrom(
      "director_pay_notice",
      yearStart,
      current.firstMonth,
      current.year,
    );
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
  // The choice of the consumption tax method of the next period: the notice
  // goes to the tax office before that period starts.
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
