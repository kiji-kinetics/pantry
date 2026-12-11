import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import {
  parseBooksCorrectionRequest,
  parseBooksManualEntryRequest,
  parseBooksReverseRequest,
  parseBooksSetupRequest,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import type { Result } from "@kiji-kinetics/kernel/result";

import {
  correctLedgerEntry,
  postManualEntry,
  readAccountLedger,
  readBooksMonth,
  readBooksView,
  reverseLedgerEntry,
  setUpBooks,
  type BooksFailure,
} from "../../books";

/**
 * The books of the shop (Plan 110). Only an admin and the owner read or
 * change them:
 *
 *   GET  …/books                                  the state, the chart, the months
 *   POST …/books/setup                            the setup and the opening entry
 *   GET  …/books/months/<month>                   the trial balance and the entries
 *   GET  …/books/accounts/<code>/ledger/<month>   the account ledger
 *   POST …/books/entries                          a manual entry
 *   POST …/books/entries/<entryId>/reverse        the reversal of an entry
 *   POST …/books/entries/<entryId>/correct        the reversal and the corrected entry
 *
 * A manual entry takes the idempotency key of its request as its source, so a
 * second send posts nothing.
 */

export type BooksControlRoute = Readonly<{
  kind: "books";
  organisationIdRaw: string;
  rest: readonly string[];
}>;

const BOOKS_PATH = /^\/v1\/control\/organisations\/([^/]+)\/books(\/.*)?$/u;
const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;
const REQUEST_KEY = /^[A-Za-z0-9_-]{8,120}$/u;

export function matchBooksControlRoute(
  pathname: string,
): BooksControlRoute | null {
  const match = BOOKS_PATH.exec(pathname);
  if (match?.[1] === undefined) return null;
  return {
    kind: "books",
    organisationIdRaw: decodeURIComponent(match[1]),
    rest: (match[2] ?? "")
      .split("/")
      .filter((part) => part !== "")
      .map(decodeURIComponent),
  };
}

export async function handleBooksControlRoute(
  request: Request,
  env: Env,
  route: BooksControlRoute,
): Promise<Response> {
  const [first, second, third, fourth] = route.rest;
  const mutation = request.method === "POST";
  if (!mutation && request.method !== "GET")
    return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "admin",
    mutation,
  );
  if (!authorized.ok) return authorized.response;
  const scope = {
    env,
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
  };
  const userId = authorized.authenticated.session.userId;
  const length = route.rest.length;
  if (!mutation) {
    if (length === 0) return answer(await readBooksView(scope));
    if (first === "months" && length === 2 && MONTH.test(second ?? ""))
      return answer(await readBooksMonth(scope, second!));
    if (
      first === "accounts" &&
      third === "ledger" &&
      length === 4 &&
      MONTH.test(fourth ?? "")
    )
      return answer(await readAccountLedger(scope, second!, fourth!));
    return controlError("not_found", 404);
  }
  const body = await readJsonRecord(request);
  if (!body.ok) return controlError("books_request_invalid", 422);
  if (first === "setup" && length === 1) {
    const setup = parseBooksSetupRequest(body.value);
    if (!setup.ok) return controlError("books_request_invalid", 422);
    return answer(
      await setUpBooks(scope, {
        userId,
        request: setup.value,
        now: Date.now(),
      }),
    );
  }
  // Each change carries the key of its request, so a repeat is safe.
  const requestKey = request.headers.get("idempotency-key");
  const keyed = requestKey !== null && REQUEST_KEY.test(requestKey);
  if (first === "entries" && length === 1) {
    const entry = parseBooksManualEntryRequest(body.value);
    if (!entry.ok || !keyed) return controlError("books_request_invalid", 422);
    return answer(
      await postManualEntry(scope, {
        userId,
        requestKey: requestKey!,
        request: entry.value,
      }),
    );
  }
  if (first === "entries" && third === "reverse" && length === 3) {
    const reverse = parseBooksReverseRequest(body.value);
    if (!reverse.ok || !keyed)
      return controlError("books_request_invalid", 422);
    return answer(
      await reverseLedgerEntry(scope, {
        userId,
        entryId: second!,
        memo: reverse.value.memo,
        requestKey: `form:${requestKey!}`,
      }),
    );
  }
  if (first === "entries" && third === "correct" && length === 3) {
    const correction = parseBooksCorrectionRequest(body.value);
    if (!correction.ok || !keyed)
      return controlError("books_request_invalid", 422);
    return answer(
      await correctLedgerEntry(scope, {
        userId,
        entryId: second!,
        requestKey: `form:${requestKey!}`,
        request: correction.value,
      }),
    );
  }
  return controlError("not_found", 404);
}

function answer<T>(result: Result<T, BooksFailure>): Response {
  return result.ok
    ? controlJson(result.value)
    : controlError(result.error.code, result.error.status);
}
