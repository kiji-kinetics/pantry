// The payouts of a payment provider in the books (Plan 110 phase 3). The
// commerce engine reads each entry of a Square payout once and keeps a sum
// for each entry type; Books posts each payout that arrived in a month as
// one entry, with the payout as its source: a second post writes nothing.
//
// The entry of one payout (section 2 of the plan):
//   普通預金              the net that reached the bank (debit)
//   支払手数料 (provider)  the provider's fees, at the category of its
//                         sub-account: Square `purchase_non_taxable` (debit)
//   売掛金 (provider)      the charges less the refunds, which the day close
//                         debited (credit)
//   未収入金              a chargeback or a hold that the provider took from
//                         the payout (debit), and its release (credit)
// A payout below zero has the sides the other way. An entry type that Books
// does not know waits for a person with `payout_type`: its line has no
// account. A payout whose sums do not add up to its amount waits with
// `balance`. The admin posts a month from the Books page or through a card
// of the agent; the month close of phase 7 calls the same function.
//
// The 売掛金 line of a payout clears the 売掛金 lines of the closed days that
// it pays (`ledger_clearing`, the open items): the provider pays the days in
// order, so the oldest open day lines come first. A refund line of a day
// clears a sale line first, so the days that the payout paid in full have no
// open amount; what the payout does not cover stays open for the month close.
import type {
  CommerceBankPayoutsV1,
  CommerceBankPayoutV1,
} from "@kiji-kinetics/commerce-contracts/records/api-bank-payouts";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import {
  ledgerNextMonth,
  type LedgerEntry,
  type LedgerOpenItem,
  type LinkLedgerClearing,
} from "@kiji-kinetics/ledger-contracts";
import {
  booksReason,
  type BooksPayoutCheck,
  type BooksPayoutsResult,
} from "@kiji-kinetics/area-books-contract/ui/books-view";

import {
  UNAVAILABLE,
  boundLedger,
  ensureSubAccount,
  failure,
  personActor,
  postableLines,
  sourceIdsOfMonth,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import {
  providerFeeSubAccount,
  providerSubAccount,
  type SubAccount,
} from "./providers";
import { setUpState } from "./receipts";
import { DAY_CLOSE_SOURCE } from "./day-close";

/** The source of a payout's entry; its id is `<provider>:<payout id>`. */
export const PAYOUT_SOURCE = "payout";

/**
 * The payouts that arrive in a window of calendar days, with the sums of
 * the entries that the engine read; null when the shop has no merchant.
 * Commerce owns the engine's client; the Worker wires its read to this port,
 * so Books imports no Commerce file.
 */
export type BooksBankPayoutsPort = (
  input: Readonly<{
    env: Env;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    start: string;
    end: string;
  }>,
) => Promise<Result<CommerceBankPayoutsV1 | null, "commerce_unavailable">>;

export const booksBankPayouts =
  definePort<BooksBankPayoutsPort>("books_bank_payouts");

const COMMERCE_UNAVAILABLE = { code: "commerce_unavailable", status: 503 };

/**
 * Posts each payout that arrived in the month, for the person who asked. A
 * payout that is in the books already, or whose row a person decided,
 * writes nothing.
 */
export async function postMonthPayouts(
  scope: BooksScope & Readonly<{ env: Env }>,
  input: Readonly<{ userId: string; month: string }>,
): Promise<BooksResult<BooksPayoutsResult>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  const read = await readMonthPayouts(
    { ...scope, ledger, booksId, currency: state.value.books.currency },
    input.month,
  );
  if (!read.ok) return read;
  const result: Record<"posted" | "waiting" | "inBooks" | "unread", number> = {
    posted: 0,
    waiting: 0,
    inBooks: read.value.inBooks,
    unread: read.value.unread,
  };
  const { accounts } = state.value;
  /** The sub-accounts that this post has made sure of. */
  const ensured = new Set<string>();
  for (const { payout, entry } of read.value.pending) {
    for (const { accountCode, sub } of entry.subAccounts) {
      const account = accounts.find((each) => each.code === accountCode);
      const key = `${accountCode}/${sub.code}`;
      if (account === undefined || ensured.has(key)) continue;
      const added = await ensureSubAccount(ledger, booksId, account, sub);
      if (!added.ok) return added;
      ensured.add(key);
    }
    const outcome = await postPayout(
      { ledger, booksId, actorId: input.userId },
      payout,
      entry,
    );
    if (!outcome.ok) return outcome;
    result[outcome.value] += 1;
  }
  return { ok: true, value: { month: input.month, ...result } };
}

/** A payout of a month that is not in the books, with its entry. */
type PendingPayout = Readonly<{
  payout: CommerceBankPayoutV1;
  entry: PayoutEntry;
}>;

/**
 * The payouts that arrived in a month and are not in the books yet, each
 * with its entry; the count of those in the books and of those not read.
 * It writes nothing: the post and the month close both read it.
 */
export async function readMonthPayouts(
  scope: BooksScope &
    Readonly<{
      env: Env;
      ledger: LedgerClient;
      booksId: string;
      currency: string;
    }>,
  month: string,
): Promise<
  BooksResult<
    Readonly<{
      pending: readonly PendingPayout[];
      inBooks: number;
      unread: number;
    }>
  >
> {
  const read = await booksBankPayouts.use()({
    env: scope.env,
    db: scope.db,
    organisationId: scope.organisationId,
    ...monthWindow(month),
  });
  if (!read.ok) return { ok: false, error: COMMERCE_UNAVAILABLE };
  const payouts = (read.value?.payouts ?? []).filter(
    (payout) => payout.status === "arrived",
  );
  const inBooks =
    payouts.length === 0
      ? new Set<string>()
      : await sourceIdsOfMonth(scope.ledger, scope.booksId, {
          month,
          sourceKind: PAYOUT_SOURCE,
        });
  if (!(inBooks instanceof Set)) return inBooks;
  const pending: PendingPayout[] = [];
  let found = 0;
  let unread = 0;
  for (const payout of payouts) {
    if (inBooks.has(sourceId(payout))) {
      found += 1;
      continue;
    }
    if (payout.entries === undefined) {
      unread += 1;
      continue;
    }
    const entry = payoutEntry(payout, scope.currency);
    // A payout of nothing has no entry.
    if (entry.lines.length > 0) pending.push({ payout, entry });
  }
  return { ok: true, value: { pending, inBooks: found, unread } };
}

/** The entry of a payout posts by itself: no check stops it, each line has an account. */
export function payoutPostsItself(entry: PayoutEntry): boolean {
  return entry.checks.size === 0 && postableLines(entry.lines) !== null;
}

/** The memo of the entry of a payout. */
export function payoutMemo(payout: CommerceBankPayoutV1): string {
  return `${providerSubAccount(payout.provider).nameJa} 入金 ${payout.arrivalDate}`;
}

function sourceId(payout: CommerceBankPayoutV1): string {
  return `${payout.provider}:${payout.payoutId}`;
}

/** The first day of the month and the first day of the next month. */
function monthWindow(month: string): Readonly<{ start: string; end: string }> {
  return { start: `${month}-01`, end: `${ledgerNextMonth(month)}-01` };
}

type Bound = Readonly<{
  ledger: LedgerClient;
  booksId: string;
  actorId: string;
}>;

/** Posts one payout, or keeps it as a row that waits with its checks. */
async function postPayout(
  bound: Bound,
  payout: CommerceBankPayoutV1,
  entry: PayoutEntry,
): Promise<BooksResult<"posted" | "waiting" | "inBooks">> {
  const { ledger, booksId } = bound;
  const source = { kind: PAYOUT_SOURCE, id: sourceId(payout) };
  const memo = payoutMemo(payout);
  const actor = personActor(bound.actorId);
  const checks = [...entry.checks];
  const postable = postableLines(entry.lines);
  if (checks.length === 0 && postable !== null) {
    const posted = await ledger.post(booksId, {
      bookDate: payout.arrivalDate,
      source,
      memo,
      actor,
      lines: postable,
    });
    if (posted.ok) {
      const linked = await linkPayoutToDays(bound, payout, posted.value);
      return linked.ok ? { ok: true, value: "posted" } : linked;
    }
    if (posted.code === "source_conflict")
      return { ok: true, value: "inBooks" };
    const refused = failure(posted);
    if (refused === UNAVAILABLE) return { ok: false, error: refused };
    // The payout has a row: the row decides, and the draft below answers it.
    if (posted.code !== "draft_exists")
      checks.push(posted.code === "period_closed" ? "month_closed" : "posting");
  }
  const created = await ledger.createDraft(booksId, {
    bookDate: payout.arrivalDate,
    source,
    memo,
    actor,
    reason: booksReason("payout", checks),
    lines: entry.lines.map(({ accountCode, subAccountCode, ...line }) =>
      accountCode === null
        ? line
        : {
            ...line,
            accountCode,
            ...(subAccountCode === undefined ? {} : { subAccountCode }),
          },
    ),
  });
  if (created.ok)
    return {
      ok: true,
      value: created.value.state === "waiting" ? "waiting" : "inBooks",
    };
  if (created.code === "draft_exists") return { ok: true, value: "waiting" };
  return { ok: false, error: failure(created) };
}

/**
 * Links the 売掛金 line of a posted payout to the open 売掛金 lines of the
 * closed days up to its arrival, the oldest first. The payout is the key of
 * the links, so a repeat adds none.
 */
async function linkPayoutToDays(
  bound: Bound,
  payout: CommerceBankPayoutV1,
  entry: LedgerEntry,
): Promise<BooksResult<null>> {
  const receivable = providerSubAccount(payout.provider).code;
  const payoutLine = entry.lines.find(
    (line) =>
      line.accountCode === "accounts_receivable" &&
      line.subAccountCode === receivable &&
      line.side === "credit",
  );
  if (payoutLine === undefined) return { ok: true, value: null };
  const open = await bound.ledger.listOpenItems(bound.booksId, {
    accountCode: "accounts_receivable",
    subAccountCode: receivable,
    date: payout.arrivalDate,
  });
  if (!open.ok) return { ok: false, error: failure(open) };
  const days = open.value.items.filter(
    (item) =>
      item.source.kind === DAY_CLOSE_SOURCE &&
      item.bookDate <= payout.arrivalDate,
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
    const linked = await bound.ledger.linkClearing(bound.booksId, {
      requestKey: `payout:${sourceId(payout)}:${String(start)}`,
      actor: personActor(bound.actorId),
      links: links.slice(start, start + CLEARING_BATCH),
    });
    if (!linked.ok) return { ok: false, error: failure(linked) };
  }
  return { ok: true, value: null };
}

/** The links of one engine call. */
const CLEARING_BATCH = 50;

type ClearingLink = LinkLedgerClearing["links"][number];

type Clearer = Pick<LedgerOpenItem, "entryId" | "lineNo" | "openAmount">;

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

/** A line of a payout; an account of null is for the person to choose. */
type PayoutLine = Readonly<{
  accountCode: string | null;
  subAccountCode?: string;
  side: "debit" | "credit";
  amount: number;
  memo: string;
}>;

type PayoutEntry = Readonly<{
  lines: readonly PayoutLine[];
  checks: ReadonlySet<BooksPayoutCheck>;
  subAccounts: readonly Readonly<{ accountCode: string; sub: SubAccount }>[];
}>;

/**
 * The lines of one payout, the checks that keep it from posting by itself,
 * and the sub-accounts that its lines need. Each amount is signed: a debit
 * below zero is a credit, and the other way.
 */
function payoutEntry(
  payout: CommerceBankPayoutV1,
  currency: string,
): PayoutEntry {
  const sums = payout.entries ?? [];
  const checks = new Set<BooksPayoutCheck>();
  const lines: PayoutLine[] = [];
  const provider = payout.provider;
  const receivable = providerSubAccount(provider);
  const fees = providerFeeSubAccount(provider);
  const name = receivable.nameJa;
  if (payout.amount.currency !== currency) checks.add("currency");
  // The provider's own numbers: each net is the gross less its fee, and the
  // nets add up to the payout.
  const nets = sums.reduce((total, sum) => total + sum.netMinor, 0);
  if (
    nets !== payout.amount.amountMinor ||
    sums.some((sum) => sum.netMinor !== sum.grossMinor - sum.feeMinor)
  )
    checks.add("balance");
  const line = (
    place: Pick<PayoutLine, "accountCode" | "subAccountCode">,
    debit: number,
    memo: string,
  ) => {
    if (debit !== 0)
      lines.push({
        ...place,
        side: debit > 0 ? "debit" : "credit",
        amount: Math.abs(debit),
        memo,
      });
  };
  const total = (
    kinds: readonly string[],
    amount: (sum: (typeof sums)[number]) => number,
  ) =>
    sums
      .filter((sum) => kinds.includes(sum.kind))
      .reduce((sum, each) => sum + amount(each), 0);
  line(
    { accountCode: "ordinary_deposits" },
    payout.amount.amountMinor,
    `${name} 入金`,
  );
  // The fee of each entry, and the whole of an entry that is a fee.
  line(
    { accountCode: "fees", subAccountCode: fees.code },
    total(KNOWN_KINDS, (sum) => sum.feeMinor) -
      total(["fee"], (sum) => sum.grossMinor),
    `${name} 手数料`,
  );
  line(
    { accountCode: "accounts_receivable", subAccountCode: receivable.code },
    -total(["charge", "refund"], (sum) => sum.grossMinor),
    `${name} 売上の入金`,
  );
  line(
    { accountCode: "other_receivables" },
    -total(["dispute", "hold"], (sum) => sum.grossMinor),
    `${name} チャージバック・保留`,
  );
  for (const sum of sums.filter((each) => each.kind === "other")) {
    checks.add("payout_type");
    line({ accountCode: null }, -sum.netMinor, `${name} ${sum.type}`);
  }
  return {
    lines,
    checks,
    subAccounts: [
      { accountCode: "accounts_receivable", sub: receivable },
      { accountCode: "fees", sub: fees },
    ],
  };
}

/** The kinds of entry that Books posts by itself. */
const KNOWN_KINDS = ["charge", "refund", "fee", "dispute", "hold"] as const;
