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
  type LedgerAccount,
} from "@kiji-kinetics/ledger-contracts";
import {
  booksReason,
  type BooksPayoutCheck,
  type BooksPayoutsResult,
} from "@kiji-kinetics/area-books-contract/ui/books-view";

import {
  BANK_ACCOUNT,
  UNAVAILABLE,
  bankLine,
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
import { readPayoutBanks } from "./data/payout-banks";
import { PAYOUT_SOURCE, clearMonthPayouts, clearPaidDays } from "./paid-days";
import { setUpState } from "./receipts";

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

export async function postMonthPayouts(
  scope: BooksScope & Readonly<{ env: Env }>,
  input: Readonly<{ userId: string; month: string }>,
): Promise<BooksResult<BooksPayoutsResult>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  const healed = await clearMonthPayouts({ ledger, booksId }, input.month);
  if (!healed.ok) return healed;
  const read = await readMonthPayouts(
    {
      ...scope,
      ledger,
      booksId,
      currency: state.value.books.currency,
      accounts: state.value.accounts,
    },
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

type PendingPayout = Readonly<{
  payout: CommerceBankPayoutV1;
  entry: PayoutEntry;
}>;

export async function readMonthPayouts(
  scope: BooksScope &
    Readonly<{
      env: Env;
      ledger: LedgerClient;
      booksId: string;
      currency: string;
      accounts: readonly LedgerAccount[];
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
  const banks =
    payouts.length === 0
      ? new Map<string, string>()
      : await readPayoutBanks(scope.db, scope.organisationId);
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
    const entry = payoutEntry(
      payout,
      scope.currency,
      bankLine(scope.accounts, banks.get(payout.provider)),
    );
    if (entry.lines.length > 0) pending.push({ payout, entry });
  }
  return { ok: true, value: { pending, inBooks: found, unread } };
}

export function payoutPostsItself(entry: PayoutEntry): boolean {
  return entry.checks.size === 0 && postableLines(entry.lines) !== null;
}

export function payoutMemo(payout: CommerceBankPayoutV1): string {
  return `${providerSubAccount(payout.provider).nameJa} 入金 ${payout.arrivalDate}`;
}

function sourceId(payout: CommerceBankPayoutV1): string {
  return `${payout.provider}:${payout.payoutId}`;
}

function monthWindow(month: string): Readonly<{ start: string; end: string }> {
  return { start: `${month}-01`, end: `${ledgerNextMonth(month)}-01` };
}

type Bound = Readonly<{
  ledger: LedgerClient;
  booksId: string;
  actorId: string;
}>;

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
      const linked = await clearPaidDays(bound, [posted.value]);
      return linked.ok ? { ok: true, value: "posted" } : linked;
    }
    if (posted.code === "source_conflict")
      return { ok: true, value: "inBooks" };
    const refused = failure(posted);
    if (refused === UNAVAILABLE) return { ok: false, error: refused };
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

function payoutEntry(
  payout: CommerceBankPayoutV1,
  currency: string,
  bank: Readonly<{ accountCode: string; subAccountCode?: string }> | null,
): PayoutEntry {
  const sums = payout.entries ?? [];
  const checks = new Set<BooksPayoutCheck>();
  const lines: PayoutLine[] = [];
  const provider = payout.provider;
  const receivable = providerSubAccount(provider);
  const fees = providerFeeSubAccount(provider);
  const name = receivable.nameJa;
  if (payout.amount.currency !== currency) checks.add("currency");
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
  if (bank === null) checks.add("bank");
  line(
    bank ?? { accountCode: BANK_ACCOUNT },
    payout.amount.amountMinor,
    `${name} 入金`,
  );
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

const KNOWN_KINDS = ["charge", "refund", "fee", "dispute", "hold"] as const;
