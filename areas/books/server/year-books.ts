// The entries of a business year (Plan 113): the checks of the year end and
// the tax returns read each live entry of the months of a year one time, on
// the read of a person. Nothing is stored.
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import {
  ledgerEntryStatus,
  ledgerNextMonth,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";

import { failure, type BooksResult } from "./ledger-scope";

/** Each live entry of the months from `firstMonth` to `lastMonth`, in book order. */
export async function readYearEntries(
  ledger: LedgerClient,
  booksId: string,
  year: Readonly<{ firstMonth: string; lastMonth: string }>,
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
        if (ledgerEntryStatus(entry) === "live") entries.push(entry);
      cursor = page.value.nextCursor ?? undefined;
    } while (cursor !== undefined);
  }
  return { ok: true, value: entries };
}
