// The days that a payout of a payment provider pays (Plan 110). The day
// close debits 売掛金 of the provider for each closed day; a payout credits
// it. The provider pays the days in order, so the 売掛金 line of a payout
// clears the open 売掛金 lines of the closed days on or before its date
// (`ledger_clearing`, the open items), the oldest first. A refund line of a
// day clears a sale line first, so the days that the payout paid in full
// have no open amount; what the payout does not cover stays open for the
// month close. A Square payout (payouts.ts) and the KOMOJU or GMO line of a
// bank statement after its fee (statements.ts) both call `clearPaidDays`.
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import type {
  LedgerEntry,
  LedgerOpenItem,
  LinkLedgerClearing,
} from "@kiji-kinetics/ledger-contracts";

import { DAY_CLOSE_SOURCE } from "./day-close";
import { failure, personActor, type BooksResult } from "./ledger-scope";

/** The links of one engine call. */
const CLEARING_BATCH = 50;

type ClearingLink = LinkLedgerClearing["links"][number];

type Clearer = Pick<LedgerOpenItem, "entryId" | "lineNo" | "openAmount">;

/**
 * Links the 売掛金 credit line of a posted payout to the open 売掛金 lines of
 * the provider's closed days on or before `date`, the oldest first, up to
 * the line's amount. `receivable` is the provider's sub-account of 売掛金.
 * The payout's `key` keys the links, so a repeat adds none.
 */
export async function clearPaidDays(
  books: Readonly<{ ledger: LedgerClient; booksId: string; actorId: string }>,
  payout: Readonly<{
    entry: LedgerEntry;
    receivable: string;
    date: string;
    key: string;
  }>,
): Promise<BooksResult<null>> {
  const { entry, receivable, date } = payout;
  const payoutLine = entry.lines.find(
    (line) =>
      line.accountCode === "accounts_receivable" &&
      line.subAccountCode === receivable &&
      line.side === "credit",
  );
  if (payoutLine === undefined) return { ok: true, value: null };
  const open = await books.ledger.listOpenItems(books.booksId, {
    accountCode: "accounts_receivable",
    subAccountCode: receivable,
    date,
  });
  if (!open.ok) return { ok: false, error: failure(open) };
  const days = open.value.items.filter(
    (item) => item.source.kind === DAY_CLOSE_SOURCE && item.bookDate <= date,
  );
  const links = dayLinks(
    days.filter((item) => item.side === "debit"),
    [
      ...days.filter((item) => item.side === "credit"),
      {
        entryId: entry.entryId,
        lineNo: payoutLine.lineNo,
        openAmount: payoutLine.amount,
      },
    ],
  );
  for (let start = 0; start < links.length; start += CLEARING_BATCH) {
    const linked = await books.ledger.linkClearing(books.booksId, {
      requestKey: `payout:${payout.key}:${String(start)}`,
      actor: personActor(books.actorId),
      links: links.slice(start, start + CLEARING_BATCH),
    });
    if (!linked.ok) return { ok: false, error: failure(linked) };
  }
  return { ok: true, value: null };
}

/**
 * Each clearing line, in order, takes the oldest sale lines that are still
 * open, up to its own open amount.
 */
function dayLinks(
  sales: readonly LedgerOpenItem[],
  clearers: readonly Clearer[],
): ClearingLink[] {
  const left = sales
    .toSorted(
      (first, second) =>
        first.bookDate.localeCompare(second.bookDate) ||
        first.entryId.localeCompare(second.entryId) ||
        first.lineNo - second.lineNo,
    )
    .map((sale) => ({ sale, open: sale.openAmount }));
  const links: ClearingLink[] = [];
  for (const clearer of clearers) {
    let amount = clearer.openAmount;
    for (const each of left) {
      if (amount === 0) break;
      if (each.open === 0) continue;
      const part = Math.min(amount, each.open);
      links.push({
        clearing: { entryId: clearer.entryId, lineNo: clearer.lineNo },
        cleared: { entryId: each.sale.entryId, lineNo: each.sale.lineNo },
        amount: part,
      });
      each.open -= part;
      amount -= part;
    }
  }
  return links;
}
