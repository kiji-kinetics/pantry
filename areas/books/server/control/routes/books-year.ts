import { readBooksAssets } from "../../assets";
import { readAssetReturn } from "../../asset-returns";
import { readCompanyReturn } from "../../company-returns";
import type { BooksResult, BooksScope } from "../../ledger-scope";
import {
  readBooksYearFacts,
  readConsumptionReturn,
  saveBooksYearFacts,
} from "../../returns";
import { readSoleReturn } from "../../sole-returns";
import { readBooksDates, readBooksYear, readBooksYears } from "../../year-end";

const YEAR = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;

/**
 * The year end of the books (Plan 113), a part of the Books routes; only an
 * admin and the owner reach it:
 *
 *   GET  …/books/dates                    the list of dates: the next choices and returns
 *   GET  …/books/years                    each business year, the newest first
 *   GET  …/books/years/<year>             the Year sheet: the statements and the checks
 *   GET  …/books/years/<year>/assets      the Assets sheet: each asset with its write-off
 *   GET  …/books/years/<year>/facts       the facts of the year that a person types for the returns
 *   POST …/books/years/<year>/facts       new facts of the year
 *   GET  …/books/years/<year>/returns/consumption   the consumption tax return, calculated
 *   GET  …/books/years/<year>/returns/corporate     the corporate tax return, calculated
 *   GET  …/books/years/<year>/returns/local         the Tokyo return, calculated
 *   GET  …/books/years/<year>/returns/income        the blue return statements of a sole proprietor
 *   GET  …/books/years/<year>/returns/assets        the return of depreciable assets of the next 1 January
 *
 * A year is its first month on the calendar of the business year
 * (`2026-04`). Null means that the path is not of the year end.
 */
export async function readBooksYearRoute(
  scope: BooksScope,
  rest: readonly string[],
): Promise<BooksResult<unknown> | null> {
  const [first, second, third] = rest;
  if (first === "dates" && rest.length === 1)
    return readBooksDates(scope, Date.now());
  if (first !== "years") return null;
  if (rest.length === 1) return readBooksYears(scope);
  if (!YEAR.test(second ?? "")) return null;
  if (rest.length === 2) return readBooksYear(scope, second!);
  if (rest.length === 3 && third === "assets")
    return readBooksAssets(scope, second!);
  if (rest.length === 3 && third === "facts")
    return readBooksYearFacts(scope, second!);
  if (rest.length !== 4 || third !== "returns") return null;
  if (rest[3] === "consumption") return readConsumptionReturn(scope, second!);
  if (rest[3] === "income") return readSoleReturn(scope, second!);
  if (rest[3] === "assets") return readAssetReturn(scope, second!);
  return rest[3] === "corporate" || rest[3] === "local"
    ? readCompanyReturn(scope, second!, rest[3])
    : null;
}

/**
 * A change of the year end that is not an operation: the facts of a year,
 * which a person types on the Returns sheet. Null means that the path is
 * not this change. The assets, the write-off, the tax entries and the close
 * of a year are operations (FND-12, `../../operations/`).
 */
export async function changeBooksYearRoute(
  scope: BooksScope,
  input: Readonly<{ rest: readonly string[]; body: unknown; userId: string }>,
): Promise<BooksResult<unknown> | null> {
  const [first, second, third] = input.rest;
  if (
    first !== "years" ||
    !YEAR.test(second ?? "") ||
    third !== "facts" ||
    input.rest.length !== 3
  )
    return null;
  // A request may send one part of the facts; the other parts stay.
  return saveBooksYearFacts(scope, {
    userId: input.userId,
    year: second!,
    facts: input.body,
    now: Date.now(),
  });
}
