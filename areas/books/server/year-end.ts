// The year end of the books (Plan 113 phase 2): the business years, the
// Year sheet of one year with its statements and its checks, and the year
// close. The engine keeps the year and gives the statements; Books runs the
// checks (`year-checks.ts`) and sends the close with the proof: the two
// figures that the person saw, and each check with the items that the
// person accepted. The engine closes nothing when a month is open, a draft
// waits, a check is open or a figure differs from the books.
import {
  ledgerBusinessYear,
  ledgerLocalDate,
  ledgerPreviousMonth,
} from "@kiji-kinetics/ledger-contracts";
import {
  booksTaxDates,
  type BooksTaxDatesView,
} from "@kiji-kinetics/area-books-contract/ui/tax-dates";
import {
  BOOKS_YEAR_CHECKS,
  booksYearCheckKey,
  type BooksYearCloseRequest,
  type BooksYearList,
  type BooksYearView,
} from "@kiji-kinetics/area-books-contract/ui/year-end";

import {
  boundLedger,
  failure,
  fromLedger,
  personActor,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { setUpState } from "./receipts";
import { readConsumptionMethodEffect } from "./returns";
import { yearCheckItems } from "./year-checks";

/** Each business year of the books, the newest first. */
export async function readBooksYears(
  scope: BooksScope,
): Promise<BooksResult<BooksYearList>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  return fromLedger(await bound.value.ledger.listYears(bound.value.booksId));
}

/**
 * The list of dates: the next dates of the choices that change tax and of
 * the returns, from today on the clock of the books. It writes nothing.
 */
export async function readBooksDates(
  scope: BooksScope,
  now: number,
): Promise<BooksResult<BooksTaxDatesView>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const state = await setUpState(bound.value.ledger, bound.value.booksId);
  if (!state.ok) return state;
  const { books, timeZone } = state.value;
  const today = ledgerLocalDate(new Date(now).toISOString(), timeZone);
  const current = ledgerBusinessYear(books, today.slice(0, 7));
  // The choice of the method for the next period, in the yen of this year.
  const effect = await readConsumptionMethodEffect(scope, current.year);
  if (!effect.ok) return effect;
  return {
    ok: true,
    value: {
      today,
      dates: booksTaxDates({
        methodEffect: effect.value,
        form: books.form,
        exempt: books.taxMethod === "exempt",
        firstMonth: books.firstMonth,
        current,
        previous:
          current.firstMonth > books.firstMonth
            ? ledgerBusinessYear(books, ledgerPreviousMonth(current.firstMonth))
            : null,
        today,
      }),
    },
  };
}

/** The Year sheet of one business year; it writes nothing. */
export async function readBooksYear(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<BooksYearView>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  const [read, statements, writeOff] = await Promise.all([
    ledger.readYear(booksId, year),
    ledger.readStatements(booksId, year),
    ledger.readDepreciation(booksId, year),
  ]);
  if (!read.ok) return { ok: false, error: failure(read) };
  if (!statements.ok) return { ok: false, error: failure(statements) };
  if (!writeOff.ok) return { ok: false, error: failure(writeOff) };
  // A closed year keeps its proof; its checks do not run again.
  const checks =
    read.value.state === "closed"
      ? { ok: true as const, value: [] }
      : await yearCheckItems({
          ledger,
          booksId,
          state: state.value,
          year: read.value,
          writeOff: writeOff.value,
        });
  if (!checks.ok) return checks;
  return {
    ok: true,
    value: {
      year: read.value,
      statements: statements.value,
      checks: checks.value,
    },
  };
}

/**
 * Closes a business year for the person. The checks run again here: an
 * item that blocks, or that the person did not accept, leaves its check
 * open, and the engine then refuses the close (`year_checks_open`). The
 * proof keeps each check with the items that the person accepted.
 */
export async function closeBooksYear(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    year: string;
    request: BooksYearCloseRequest;
  }>,
): Promise<BooksResult<BooksYearView>> {
  const view = await readBooksYear(scope, input.year);
  if (!view.ok) return view;
  if (view.value.year.state === "closed") return view;
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const accepted = new Set(input.request.accepted);
  const closed = await bound.value.ledger.closeYear(
    bound.value.booksId,
    input.year,
    {
      actor: personActor(input.userId),
      proof: {
        netIncome: input.request.netIncome,
        totalAssets: input.request.totalAssets,
        checks: BOOKS_YEAR_CHECKS.map((check) => {
          const items = view.value.checks.filter(
            (each) => each.check === check,
          );
          const open = items.filter(
            (each) => each.blocking || !accepted.has(booksYearCheckKey(each)),
          );
          return {
            code: check,
            state: open.length === 0 ? ("ok" as const) : ("todo" as const),
            // What the person accepted, or what is still open.
            detail: (open.length === 0 ? items : open)
              .map((each) => each.key)
              .join(" ")
              .slice(0, 500),
          };
        }),
      },
    },
  );
  if (!closed.ok) return { ok: false, error: failure(closed) };
  return readBooksYear(scope, input.year);
}
