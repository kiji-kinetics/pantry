// The days that a payout of a payment provider pays (Plan 110). The day
// close debits 売掛金 of the provider for each closed day; a payout credits
// it. The provider pays the days in order, so the 売掛金 line of a payout
// clears the open 売掛金 lines of the closed days on or before its date
// (`ledger_clearing`, the open items), the oldest first. A refund line of a
// day clears a sale line first, so the days that the payout paid in full
// have no open amount; what the payout does not cover stays open for the
// month close.
//
// A payout is an entry with the source `payout` (a Square payout,
// payouts.ts), or the entry of a KOMOJU or GMO line of a bank statement
// (statements.ts). Each post of either clears its days (`clearPostedPayout`).
// Each run reads the open amounts first and links only what is still open,
// so a run after a failed link call adds the missing links, and a run with
// every link in place writes nothing: a repeat of "Post the payouts" and
// the month close run `clearMonthPayouts` for the payouts of the month.
// The links are the app's (`books.paid_days`), keyed by their content only:
// two people who heal the same payout at one time send the same call, and
// the engine answers the second with the links of the first.
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import {
  LEDGER_STATEMENT_LINE_SOURCE,
  ledgerEntryStatus,
  type LedgerActor,
  type LedgerEntry,
  type LedgerLine,
  type LedgerOpenItem,
  type LinkLedgerClearing,
} from "@kiji-kinetics/ledger-contracts";
import { sha256Hex } from "@kiji-kinetics/std";

import { DAY_CLOSE_SOURCE } from "./day-close";
import {
  allEntries,
  allOpenItems,
  failure,
  type BooksResult,
} from "./ledger-scope";
import { BANK_LINE_RECEIVABLES } from "./providers";

/** The source of a payout's entry; its id is `<provider>:<payout id>`. */
export const PAYOUT_SOURCE = "payout";

const RECEIVABLE = "accounts_receivable";

/** The links of one engine call. */
const CLEARING_BATCH = 50;

/** The actor of the links: the app, whoever's post or heal sends them. */
const PAID_DAYS_ACTOR: LedgerActor = { kind: "app", id: "books.paid_days" };

type Books = Readonly<{
  ledger: LedgerClient;
  booksId: string;
}>;

type ClearingLink = LinkLedgerClearing["links"][number];

/** A line that clears, with what is still open of it. */
type Clearer = Pick<LedgerOpenItem, "entryId" | "lineNo" | "openAmount">;

/** The 売掛金 line of a payout and the date up to which it pays. */
type PayoutLine = Readonly<{
  entryId: string;
  lineNo: number;
  receivable: string;
  date: string;
}>;

/** A line of an entry or of a row that waits, whose account may be open. */
type AnyLine = Readonly<{
  accountCode: string | null;
  subAccountCode: string | null;
  side: LedgerLine["side"];
}>;

/**
 * The sub-account of the 売掛金 credit line of a payout: any provider's for
 * the source `payout`, KOMOJU's or GMO's for a bank line. Null for any
 * other entry or row.
 */
function payoutReceivable(
  source: LedgerEntry["source"],
  lines: readonly AnyLine[],
): string | null {
  const line = lines.find(
    (each) =>
      each.accountCode === RECEIVABLE &&
      each.side === "credit" &&
      each.subAccountCode !== null,
  );
  const receivable = line?.subAccountCode ?? null;
  if (receivable === null) return null;
  if (source.kind === PAYOUT_SOURCE) return receivable;
  return source.kind === LEDGER_STATEMENT_LINE_SOURCE &&
    BANK_LINE_RECEIVABLES.has(receivable)
    ? receivable
    : null;
}

function payoutOf(entry: LedgerEntry): PayoutLine | null {
  if (ledgerEntryStatus(entry) !== "live") return null;
  const receivable = payoutReceivable(entry.source, entry.lines);
  const line = entry.lines.find(
    (each) =>
      each.accountCode === RECEIVABLE &&
      each.side === "credit" &&
      each.subAccountCode === receivable,
  );
  return receivable === null || line === undefined
    ? null
    : {
        entryId: entry.entryId,
        lineNo: line.lineNo,
        receivable,
        date: entry.bookDate,
      };
}

/**
 * After a post: when the row or the entry is a payout, its 売掛金 line
 * clears the days that it pays. Any other post reads and writes nothing.
 */
export async function clearPostedPayout(
  books: Books,
  posted: Readonly<{
    entryId: string | null;
    source: LedgerEntry["source"];
    lines: readonly AnyLine[];
  }>,
): Promise<BooksResult<null>> {
  if (
    posted.entryId === null ||
    payoutReceivable(posted.source, posted.lines) === null
  )
    return { ok: true, value: null };
  const entry = await books.ledger.readEntry(books.booksId, posted.entryId);
  if (!entry.ok) return { ok: false, error: failure(entry) };
  return clearPaidDays(books, [entry.value]);
}

/**
 * Clears the days of each payout of a month that are still open: the
 * missing links of a link call that failed, or of a payout that a person
 * posted again. With every link in place it only reads.
 */
export async function clearMonthPayouts(
  books: Books,
  month: string,
): Promise<BooksResult<null>> {
  const entries: LedgerEntry[] = [];
  for (const sourceKind of [PAYOUT_SOURCE, LEDGER_STATEMENT_LINE_SOURCE]) {
    const listed = await allEntries(books.ledger, books.booksId, {
      month,
      sourceKind,
    });
    if (!listed.ok) return listed;
    entries.push(...listed.value.entries);
  }
  return clearPaidDays(books, entries);
}

/**
 * Links the 売掛金 line of each payout to the open 売掛金 lines of the
 * provider's closed days on or before its date, the oldest payout and the
 * oldest day first, up to what is still open of each. Entries that are not
 * payouts are left out. One read of the open items for each provider.
 */
export async function clearPaidDays(
  books: Books,
  entries: readonly LedgerEntry[],
): Promise<BooksResult<null>> {
  const byReceivable = new Map<string, PayoutLine[]>();
  for (const entry of entries) {
    const payout = payoutOf(entry);
    if (payout === null) continue;
    const group = byReceivable.get(payout.receivable) ?? [];
    group.push(payout);
    byReceivable.set(payout.receivable, group);
  }
  for (const [receivable, payouts] of byReceivable) {
    // The open amounts of today, each page: a link of a later payout counts
    // too.
    const open = await allOpenItems(books.ledger, books.booksId, {
      accountCode: RECEIVABLE,
      subAccountCode: receivable,
    });
    if (!open.ok) return open;
    const links = dayLinks(open.value, payouts);
    for (let start = 0; start < links.length; start += CLEARING_BATCH) {
      const batch = links.slice(start, start + CLEARING_BATCH);
      // The key is the content: a repeat of the same call, by any person,
      // adds nothing, and a later run that finds other open lines sends a
      // call of its own.
      const digest = await sha256Hex(JSON.stringify(batch));
      const linked = await books.ledger.linkClearing(books.booksId, {
        requestKey: `paid-days:${digest.slice(0, 48)}`,
        actor: PAID_DAYS_ACTOR,
        links: batch,
      });
      if (!linked.ok) return { ok: false, error: failure(linked) };
    }
  }
  return { ok: true, value: null };
}

/**
 * For each payout, the oldest first: the refund lines of the days on or
 * before its date, then its own line, each take the oldest sale lines on or
 * before that date that are still open, up to its own open amount.
 */
function dayLinks(
  items: readonly LedgerOpenItem[],
  payouts: readonly PayoutLine[],
): ClearingLink[] {
  const days = items
    .filter((item) => item.source.kind === DAY_CLOSE_SOURCE)
    .toSorted(
      (first, second) =>
        first.bookDate.localeCompare(second.bookDate) ||
        first.entryId.localeCompare(second.entryId) ||
        first.lineNo - second.lineNo,
    )
    .map((item) => ({ item, open: item.openAmount }));
  const sales = days.filter((each) => each.item.side === "debit");
  const refunds = days.filter((each) => each.item.side === "credit");
  const links: ClearingLink[] = [];
  const take = (clearer: Clearer, date: string): number => {
    let amount = clearer.openAmount;
    for (const each of sales) {
      if (amount === 0 || each.item.bookDate > date) break;
      if (each.open === 0) continue;
      const part = Math.min(amount, each.open);
      links.push({
        clearing: { entryId: clearer.entryId, lineNo: clearer.lineNo },
        cleared: { entryId: each.item.entryId, lineNo: each.item.lineNo },
        amount: part,
      });
      each.open -= part;
      amount -= part;
    }
    return clearer.openAmount - amount;
  };
  for (const payout of payouts.toSorted(
    (first, second) =>
      first.date.localeCompare(second.date) ||
      first.entryId.localeCompare(second.entryId),
  )) {
    for (const refund of refunds) {
      if (refund.item.bookDate > payout.date) break;
      if (refund.open === 0) continue;
      refund.open -= take(
        { ...refund.item, openAmount: refund.open },
        payout.date,
      );
    }
    // A payout line that is not open any more has every link already.
    const own = items.find(
      (item) =>
        item.entryId === payout.entryId && item.lineNo === payout.lineNo,
    );
    if (own !== undefined) take(own, payout.date);
  }
  return links;
}
