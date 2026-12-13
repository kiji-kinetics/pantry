import {
  parseBooksAssetRequest,
  parseBooksAssetRetireRequest,
  parseBooksWriteOffRequest,
} from "@kiji-kinetics/area-books-contract/ui/assets";
import { parseBooksYearCloseRequest } from "@kiji-kinetics/area-books-contract/ui/year-end";

import {
  addBooksAsset,
  postYearWriteOff,
  readBooksAssets,
  retireBooksAsset,
} from "../../assets";
import { readAssetReturn } from "../../asset-returns";
import { postYearTaxEntries, readCompanyReturn } from "../../company-returns";
import type { BooksResult, BooksScope } from "../../ledger-scope";
import {
  readBooksYearFacts,
  readConsumptionReturn,
  saveBooksYearFacts,
} from "../../returns";
import { readSoleReturn } from "../../sole-returns";
import {
  closeBooksYear,
  readBooksDates,
  readBooksYear,
  readBooksYears,
} from "../../year-end";

const YEAR = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;
const ASSET_ID = /^ast_[0-9a-f]{32}$/u;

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
 *   POST …/books/years/<year>/tax-entries  the tax entries of the year end, posted or changed
 *   POST …/books/years/<year>/write-off   the write-off of a year that has ended, posted
 *   POST …/books/years/<year>/close       the year close, with the figures that the person saw
 *   POST …/books/assets                   a new fixed asset
 *   POST …/books/assets/<id>/retire       the end of the use of an asset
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
 * A change of the year end. `invalid` is a body that does not parse or a
 * change with no key; null means that the path is not of the year end.
 */
export async function changeBooksYearRoute(
  scope: BooksScope,
  input: Readonly<{
    rest: readonly string[];
    body: unknown;
    userId: string;
    /** The idempotency key of the request, or null when it has none. */
    requestKey: string | null;
  }>,
): Promise<BooksResult<unknown> | "invalid" | null> {
  const { rest, body, userId, requestKey } = input;
  const [first, second, third] = rest;
  if (first === "assets" && rest.length === 1) {
    const asset = parseBooksAssetRequest(body);
    if (!asset.ok || requestKey === null) return "invalid";
    return addBooksAsset(scope, {
      userId,
      requestKey: `form:${requestKey}`,
      request: asset.value,
    });
  }
  if (
    first === "assets" &&
    ASSET_ID.test(second ?? "") &&
    third === "retire" &&
    rest.length === 3
  ) {
    const retire = parseBooksAssetRetireRequest(body);
    if (!retire.ok) return "invalid";
    return retireBooksAsset(scope, {
      userId,
      assetId: second!,
      date: retire.value.date,
    });
  }
  if (first !== "years" || !YEAR.test(second ?? "") || rest.length !== 3)
    return null;
  // Each asset of a year is its own key: a second post writes nothing.
  if (third === "write-off") {
    const writeOff = parseBooksWriteOffRequest(body);
    if (!writeOff.ok) return "invalid";
    return postYearWriteOff(scope, {
      userId,
      year: second!,
      ...(writeOff.value.amounts === undefined
        ? {}
        : { amounts: writeOff.value.amounts }),
    });
  }
  if (third === "facts") {
    // A request may send one part of the facts; the other parts stay.
    return saveBooksYearFacts(scope, {
      userId,
      year: second!,
      facts: body,
      now: Date.now(),
    });
  }
  if (third === "tax-entries")
    return postYearTaxEntries(scope, { userId, year: second! });
  if (third === "close") {
    const close = parseBooksYearCloseRequest(body);
    if (!close.ok) return "invalid";
    return closeBooksYear(scope, {
      userId,
      year: second!,
      request: close.value,
    });
  }
  return null;
}
