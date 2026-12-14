// The entries of a business year (Plan 113): the checks of the year end and
// the tax returns read the entries of the months of a year one time, on the
// read of a person. Nothing is stored.
//
// A sum of a return counts each entry that is posted in the months, also a
// reversal and the entry that it reverses: then the sums equal the books of
// each month, also when a later year reverses an entry of a closed year. A
// list of a check shows only the live entries.
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import {
  ledgerEntryStatus,
  ledgerNextMonth,
  type LedgerEntry,
  type LedgerYearRead,
} from "@kiji-kinetics/ledger-contracts";

import {
  boundLedger,
  failure,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { setUpState, type SetUpState } from "./receipts";

/** The books of the Organisation that are set up: the client, the id and the state. */
export type BoundBooks = Readonly<{
  ledger: LedgerClient;
  booksId: string;
  state: SetUpState;
}>;

/** The books that are set up, or the refusal of books that are not. */
export async function bindBooks(
  scope: BooksScope,
): Promise<BooksResult<BoundBooks>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const state = await setUpState(ledger, booksId);
  return state.ok
    ? { ok: true, value: { ledger, booksId, state: state.value } }
    : state;
}

/**
 * The books that are set up with one of their business years, or the
 * refusal of a year that the books do not have (`year_not_found`).
 */
export async function bindBooksYear(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<BoundBooks & Readonly<{ year: LedgerYearRead }>>> {
  const bound = await bindBooks(scope);
  if (!bound.ok) return bound;
  const read = await bound.value.ledger.readYear(bound.value.booksId, year);
  return read.ok
    ? { ok: true, value: { ...bound.value, year: read.value } }
    : { ok: false, error: failure(read) };
}

/**
 * The entries of the months from `firstMonth` to `lastMonth`, in book order:
 * each posted entry (`posted`), or each entry that is live now (`live`).
 * `posted` leaves out an entry and its reversal when both are in the year:
 * they cancel, so each sum is the sum of the trial balance, and a list shows
 * no row that a person took back. A reversal in a later year leaves its
 * entry in this year, as the closed books keep it.
 */
export async function readYearEntries(
  ledger: LedgerClient,
  booksId: string,
  year: Readonly<{ firstMonth: string; lastMonth: string }>,
  which: "posted" | "live",
): Promise<BooksResult<LedgerEntry[]>> {
  const entries: LedgerEntry[] = [];
  for (
    let month = year.firstMonth;
    month <= year.lastMonth;
    month = ledgerNextMonth(month)
  ) {
    let cursor: string | undefined;
    do {
      const page = await ledger.listEntries(booksId, {
        month,
        ...(cursor === undefined ? {} : { cursor }),
      });
      if (!page.ok) return { ok: false, error: failure(page) };
      for (const entry of page.value.entries)
        if (which === "posted" || ledgerEntryStatus(entry) === "live")
          entries.push(entry);
      cursor = page.value.nextCursor ?? undefined;
    } while (cursor !== undefined);
  }
  if (which === "live") return { ok: true, value: entries };
  const ids = new Set(entries.map((entry) => entry.entryId));
  return {
    ok: true,
    value: entries.filter((entry) =>
      entry.reversesEntryId !== null
        ? !ids.has(entry.reversesEntryId)
        : entry.reversedByEntryId === null || !ids.has(entry.reversedByEntryId),
    ),
  };
}
