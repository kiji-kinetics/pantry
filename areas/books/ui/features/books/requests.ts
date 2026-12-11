import {
  parseBooksAccountLedgerView,
  parseBooksEntryView,
  parseBooksMonthView,
  parseBooksView,
  type BooksAccountLedgerView,
  type BooksCorrectionRequest,
  type BooksManualEntryRequest,
  type BooksMonthView,
  type BooksSetupRequest,
  type BooksView,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import type { LedgerEntry } from "@kiji-kinetics/ledger-contracts";
import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";

/** The Books page's calls to the Platform (Plan 110). */

function booksPath(organisationId: string, ...rest: string[]): string {
  return controlPath(
    organisationId,
    ["books", ...rest.map(encodeURIComponent)].join("/"),
  );
}

function valid<T>(
  parsed: { ok: true; value: T } | { ok: false },
  what: string,
): T {
  if (!parsed.ok) throw new Error(`The ${what} answer is not valid.`);
  return parsed.value;
}

export async function readBooks(
  organisationId: string,
  signal: AbortSignal,
): Promise<BooksView> {
  return valid(
    parseBooksView(await controlRead(booksPath(organisationId), signal)),
    "books",
  );
}

export async function readBooksMonth(
  organisationId: string,
  month: string,
  signal: AbortSignal,
): Promise<BooksMonthView> {
  return valid(
    parseBooksMonthView(
      await controlRead(booksPath(organisationId, "months", month), signal),
    ),
    "month",
  );
}

export async function readAccountLedger(
  organisationId: string,
  accountCode: string,
  month: string,
  signal: AbortSignal,
): Promise<BooksAccountLedgerView> {
  return valid(
    parseBooksAccountLedgerView(
      await controlRead(
        booksPath(organisationId, "accounts", accountCode, "ledger", month),
        signal,
      ),
    ),
    "account ledger",
  );
}

export async function setUpBooks(
  organisationId: string,
  request: BooksSetupRequest,
  idempotencyKey: string,
): Promise<BooksView> {
  return valid(
    parseBooksView(
      await controlMutation(
        booksPath(organisationId, "setup"),
        "POST",
        request,
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
    ),
    "books",
  );
}

/** A change of one entry: the answer is the entry that the change posted. */
async function postEntryChange(
  organisationId: string,
  path: readonly string[],
  body: object,
  idempotencyKey: string,
): Promise<LedgerEntry> {
  return valid(
    parseBooksEntryView(
      await controlMutation(
        booksPath(organisationId, ...path),
        "POST",
        body,
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
    ),
    "entry",
  );
}

export function postManualEntry(
  organisationId: string,
  request: BooksManualEntryRequest,
  idempotencyKey: string,
): Promise<LedgerEntry> {
  return postEntryChange(organisationId, ["entries"], request, idempotencyKey);
}

export function reverseEntry(
  organisationId: string,
  entryId: string,
  memo: string,
  idempotencyKey: string,
): Promise<LedgerEntry> {
  return postEntryChange(
    organisationId,
    ["entries", entryId, "reverse"],
    { memo },
    idempotencyKey,
  );
}

/** Saves an entry edited in place: its reversal and the corrected entry. */
export function correctEntry(
  organisationId: string,
  entryId: string,
  request: BooksCorrectionRequest,
  idempotencyKey: string,
): Promise<LedgerEntry> {
  return postEntryChange(
    organisationId,
    ["entries", entryId, "correct"],
    request,
    idempotencyKey,
  );
}
