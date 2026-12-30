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
  return saveBooksYearFacts(scope, {
    userId: input.userId,
    year: second!,
    facts: input.body,
    now: Date.now(),
  });
}
