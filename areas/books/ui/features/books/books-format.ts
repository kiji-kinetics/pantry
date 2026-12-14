import type { LedgerAccount } from "@kiji-kinetics/ledger-contracts";
import type { BooksView } from "@kiji-kinetics/area-books-contract/ui/books-view";
import { BOOKS_STATEMENT_ACCOUNT } from "@kiji-kinetics/area-books-contract/ui/statements";
import {
  ControlApiError,
  controlRefusalCode,
  refusalMessage,
} from "@kiji-kinetics/control/portal/control-client";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { calendarDay } from "@kiji-kinetics/ui/index";
import { portalLocale } from "@kiji-kinetics/ui/language-state";

import type { BooksText } from "./books-messages";
import { accountName } from "./entry-draft";

/** The books after their setup: the page's view of them. */
export type SetUpBooks = Extract<BooksView, { state: "set_up" }>;

export function monthWords(month: string): string {
  const [year = 0, number = 1] = month.split("-").map(Number);
  return new Date(year, number - 1, 1).toLocaleDateString(portalLocale(), {
    year: "numeric",
    month: "long",
  });
}

function localDay(date: string): Date {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** A book date as a short day of its month, such as "Dec 3". */
export function dayWords(bookDate: string): string {
  return localDay(bookDate).toLocaleDateString(portalLocale(), {
    month: "short",
    day: "numeric",
  });
}

/** A date with its year, such as "Dec 3, 2026": a year end, a first use. */
export function dateWords(date: string): string {
  return localDay(date).toLocaleDateString(portalLocale(), {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/**
 * Today on the clock of the books (`timeZone` of the view), as the engine
 * dates a day; null is the browser's clock, for a page before the setup.
 */
export function booksToday(timeZone: string | null): string {
  return calendarDay(Date.now(), timeZone);
}

/** The month of today on the clock of the books, as `booksToday`. */
export function currentMonth(timeZone: string | null): string {
  return booksToday(timeZone).slice(0, 7);
}

export function money(view: SetUpBooks, amount: number): string {
  return formatMoneyMinor(amount, view.books.currency);
}

/** The shop's bank accounts: the sub-accounts of 普通預金 that are banks. */
export function bankAccounts(view: SetUpBooks): LedgerAccount["subAccounts"] {
  return (
    view.accounts
      .find((account) => account.code === BOOKS_STATEMENT_ACCOUNT.bank)
      ?.subAccounts.filter((sub) => sub.role === "bank_account") ?? []
  );
}

export function accountLabel(view: SetUpBooks, code: string): string {
  const account = view.accounts.find((each) => each.code === code);
  return account === undefined ? code : accountName(account);
}

export function subAccountLabel(
  accounts: readonly LedgerAccount[],
  accountCode: string,
  code: string,
): string {
  const sub = accounts
    .find((each) => each.code === accountCode)
    ?.subAccounts.find((each) => each.code === code);
  return sub === undefined ? code : accountName(sub);
}

/** The name of a bank account or a card with statements, by its sub-account. */
export function statementAccountLabel(view: SetUpBooks, code: string): string {
  for (const accountCode of Object.values(BOOKS_STATEMENT_ACCOUNT)) {
    const sub = view.accounts
      .find((each) => each.code === accountCode)
      ?.subAccounts.find((each) => each.code === code);
    if (sub !== undefined) return accountName(sub);
  }
  return code;
}

/**
 * The tax category of a line in words; nothing for a line outside the tax.
 * The code shows when the books have no name for it.
 */
export function taxShown(view: SetUpBooks, code: string): string {
  const category = view.taxCategories.find((each) => each.code === code);
  if (category === undefined)
    return code === "outside_scope" || code === "not_taxable" ? "" : code;
  return category.group === "outside" ? "" : accountName(category);
}

/** The tax category that a line takes from its sub-account or its account. */
export function defaultTaxOf(
  view: SetUpBooks,
  line: Readonly<{ accountCode: string; subAccountCode: string }>,
): string | undefined {
  const account = view.accounts.find((each) => each.code === line.accountCode);
  const sub = account?.subAccounts.find(
    (each) => each.code === line.subAccountCode,
  );
  return sub?.defaultTaxCategory ?? account?.defaultTaxCategory;
}

export function failureText(error: unknown, messages: BooksText): string {
  if (error instanceof ControlApiError && error.status === 403)
    return messages.adminOnly;
  if (error instanceof ControlApiError && error.status === 503)
    return messages.unavailable;
  const code = controlRefusalCode(error);
  if (code !== null && Object.hasOwn(messages.refused, code))
    return messages.refused[code as keyof BooksText["refused"]];
  return refusalMessage(error) ?? messages.failed;
}

/** The refusals of a row that changed since the page showed it. */
const STALE = new Set([
  "entry_already_reversed",
  "entry_already_replaced",
  "draft_not_waiting",
  "decision_stale",
]);

/**
 * A refusal because another person changed the row first: the page reads it
 * again, and the typed row stays (Plan 111).
 */
export function isStaleRefusal(error: unknown): boolean {
  const code = controlRefusalCode(error);
  return code !== null && STALE.has(code);
}
