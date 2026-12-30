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
import { bindBooks, bindBooksYear } from "./year-books";
import { readConsumptionMethodEffect } from "./returns";
import { yearCheckItems } from "./year-checks";

export async function readBooksYears(
  scope: BooksScope,
): Promise<BooksResult<BooksYearList>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  return fromLedger(await bound.value.ledger.listYears(bound.value.booksId));
}

export async function readBooksDates(
  scope: BooksScope,
  now: number,
): Promise<BooksResult<BooksTaxDatesView>> {
  const bound = await bindBooks(scope);
  if (!bound.ok) return bound;
  const { books, timeZone } = bound.value.state;
  const today = ledgerLocalDate(new Date(now).toISOString(), timeZone);
  const current = ledgerBusinessYear(books, today.slice(0, 7));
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
        firstMonth: books.businessStartMonth ?? books.firstMonth,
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

export async function readBooksYear(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<BooksYearView>> {
  const bound = await bindBooksYear(scope, year);
  if (!bound.ok) return bound;
  const { ledger, booksId, state, year: read } = bound.value;
  const [statements, writeOff] = await Promise.all([
    ledger.readStatements(booksId, year),
    ledger.readDepreciation(booksId, year),
  ]);
  if (!statements.ok) return { ok: false, error: failure(statements) };
  if (!writeOff.ok) return { ok: false, error: failure(writeOff) };
  const checks =
    read.state === "closed"
      ? { ok: true as const, value: [] }
      : await yearCheckItems({
          ledger,
          booksId,
          state,
          year: read,
          writeOff: writeOff.value,
        });
  if (!checks.ok) return checks;
  return {
    ok: true,
    value: { year: read, statements: statements.value, checks: checks.value },
  };
}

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
