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
import type { BooksResult, BooksScope } from "../../ledger-scope";
import { closeBooksYear, readBooksYear, readBooksYears } from "../../year-end";

const YEAR = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;
const ASSET_ID = /^ast_[0-9a-f]{32}$/u;

/**
 * The year end of the books (Plan 113), a part of the Books routes; only an
 * admin and the owner reach it:
 *
 *   GET  …/books/years                    each business year, the newest first
 *   GET  …/books/years/<year>             the Year sheet: the statements and the checks
 *   GET  …/books/years/<year>/assets      the Assets sheet: each asset with its write-off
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
  if (first !== "years") return null;
  if (rest.length === 1) return readBooksYears(scope);
  if (!YEAR.test(second ?? "")) return null;
  if (rest.length === 2) return readBooksYear(scope, second!);
  return rest.length === 3 && third === "assets"
    ? readBooksAssets(scope, second!)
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
