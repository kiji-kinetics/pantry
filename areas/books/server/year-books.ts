import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import {
  ledgerEntryStatus,
  ledgerNextMonth,
  type LedgerEntry,
  type LedgerYearRead,
} from "@kiji-kinetics/ledger-contracts";

import {
  allEntries,
  boundLedger,
  failure,
  LEDGER_ENTRY_PAGE,
  TOO_LARGE,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { setUpState, type SetUpState } from "./receipts";

export type BoundBooks = Readonly<{
  ledger: LedgerClient;
  booksId: string;
  state: SetUpState;
}>;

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

export async function readYearEntries(
  ledger: LedgerClient,
  booksId: string,
  year: Readonly<{ firstMonth: string; lastMonth: string }>,
  which: "posted" | "live",
  limit = Number.POSITIVE_INFINITY,
): Promise<BooksResult<LedgerEntry[]>> {
  const entries: LedgerEntry[] = [];
  let read = 0;
  for (
    let month = year.firstMonth;
    month <= year.lastMonth;
    month = ledgerNextMonth(month)
  ) {
    const listed = await allEntries(
      ledger,
      booksId,
      { month },
      Math.floor((limit - read) / LEDGER_ENTRY_PAGE) + 1,
    );
    if (!listed.ok) return listed;
    read += listed.value.entries.length;
    if (listed.value.truncated || read > limit)
      return { ok: false, error: TOO_LARGE };
    for (const entry of listed.value.entries)
      if (which === "posted" || ledgerEntryStatus(entry) === "live")
        entries.push(entry);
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
