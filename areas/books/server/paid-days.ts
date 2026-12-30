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

export const PAYOUT_SOURCE = "payout";

const RECEIVABLE = "accounts_receivable";

const CLEARING_BATCH = 50;

const PAID_DAYS_ACTOR: LedgerActor = { kind: "app", id: "books.paid_days" };

type Books = Readonly<{
  ledger: LedgerClient;
  booksId: string;
}>;

type ClearingLink = LinkLedgerClearing["links"][number];

type Clearer = Pick<LedgerOpenItem, "entryId" | "lineNo" | "openAmount">;

type PayoutLine = Readonly<{
  entryId: string;
  lineNo: number;
  receivable: string;
  date: string;
}>;

type AnyLine = Readonly<{
  accountCode: string | null;
  subAccountCode: string | null;
  side: LedgerLine["side"];
}>;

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

export async function clearPostedPayout(
  books: Books,
  posted: Readonly<{
    entryId: string;
    source: LedgerEntry["source"];
    lines: readonly AnyLine[];
  }>,
): Promise<BooksResult<null>> {
  if (payoutReceivable(posted.source, posted.lines) === null)
    return { ok: true, value: null };
  const entry = await books.ledger.readEntry(books.booksId, posted.entryId);
  if (!entry.ok) return { ok: false, error: failure(entry) };
  return clearPaidDays(books, [entry.value]);
}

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
    const open = await allOpenItems(books.ledger, books.booksId, {
      accountCode: RECEIVABLE,
      subAccountCode: receivable,
    });
    if (!open.ok) return open;
    const links = dayLinks(open.value, payouts);
    for (let start = 0; start < links.length; start += CLEARING_BATCH) {
      const batch = links.slice(start, start + CLEARING_BATCH);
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
    const own = items.find(
      (item) =>
        item.entryId === payout.entryId && item.lineNo === payout.lineNo,
    );
    if (own !== undefined) take(own, payout.date);
  }
  return links;
}
