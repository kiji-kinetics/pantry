// The month close (Plan 110 phase 7, part 1). An admin or the owner closes
// a month that has ended, after the months before it. The engine keeps the
// close as a lock (`ledger_period`): `begin_close` moves the month to
// `closing`, where it takes only the entries of the close; `finish_close`
// closes it with the proof; `stop_close` opens it again.
//
// The close, in this order:
//   1. begin_close, with the source kinds of the entries of the close;
//   2. the checks, read inside the lock: the opening entry, the shop days of
//      the month (Commerce, through the port `booksShopDays`), the closed
//      days with no entry, the rows that wait, 現金 (レジ) against the next
//      float of the last close, 現金 (金庫) against the admin's count. The
//      bank and the cards are "not checked yet" until part 2;
//   3. a check that fails: stop_close. Nothing is posted, because the
//      checks run on the plan of the entries before any post;
//   4. else the entries of the close: each closed day with no entry, the
//      payouts, the fixed entries, the month-end stock and the difference of
//      the safe; then finish_close with the proof, where the engine checks
//      each figure against its books and empties 現金過不足.
// A post that fails leaves the month closing, and the next close goes on:
// each entry has its source, so a repeat posts nothing twice. A finish that
// the engine refuses stops the close; the entries of the close that posted
// stay, because an entry never changes, and the next close finds them.
// Nothing here writes Pantry D1, and nothing runs by itself: a person or
// the agent starts each close.
import type { CommerceShopDayCloseV1 } from "@kiji-kinetics/commerce-contracts/records/api-shop-day";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import {
  LEDGER_FIXED_ASSET_SOURCE,
  LEDGER_FIXED_ENTRY_SOURCE,
  ledgerBusinessYear,
  ledgerFixedEntryPlan,
  ledgerFixedEntrySource,
  ledgerLastDay,
  ledgerLocalDate,
  ledgerMonthStart,
  ledgerNextMonth,
  type LedgerCloseProof,
  type LedgerLineInput,
  type LedgerPeriodRead,
} from "@kiji-kinetics/ledger-contracts";
import type {
  BooksMonthCloseCheck,
  BooksMonthCloseCheckCode,
  BooksMonthClosePost,
  BooksMonthCloseRequest,
  BooksMonthCloseResult,
  BooksMonthCloseView,
} from "@kiji-kinetics/area-books-contract/ui/month-close";

import { postYearWriteOff } from "./assets";
import { YEAR_END_SOURCE, postYearTaxEntries } from "./company-returns";
import { DAY_CLOSE_SOURCE, closedDayLines, postMissingDay } from "./day-close";
import { postMonthFixedEntries } from "./fixed-entries";
import {
  UNAVAILABLE,
  boundLedger,
  failure,
  personActor,
  sourceIdsOfMonth,
  type BooksFailure,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { STOCK_SOURCE, postMonthStock, readMonthStock } from "./month-stock";
import {
  PAYOUT_SOURCE,
  payoutMemo,
  payoutPostsItself,
  postMonthPayouts,
  readMonthPayouts,
} from "./payouts";
import { setUpState, type SetUpState } from "./receipts";

/** The shop days of a month, as Commerce keeps them. */
type BooksShopDays = Readonly<{
  /** The closes whose local date is in the month, the oldest first. */
  closes: readonly CommerceShopDayCloseV1[];
  /** The local dates of the month with sales in the open day, which has no close. */
  openSalesDates: readonly string[];
}>;

/**
 * The shop days of a month, or null when the shop has no merchant. Commerce
 * owns the engine's client; the Worker wires its read to this port, so
 * Books imports no Commerce file.
 */
export type BooksShopDaysPort = (
  input: Readonly<{
    env: Env;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    from: string;
    to: string;
    start: string;
    end: string;
    timeZone: string;
  }>,
) => Promise<Result<BooksShopDays | null, "commerce_unavailable">>;

export const booksShopDays = definePort<BooksShopDaysPort>("books_shop_days");

/** The source kind of the entries that the close itself posts (the safe). */
const MONTH_CLOSE_SOURCE = "month_close";

/** The source kinds that a closing month takes. */
const CLOSE_SOURCE_KINDS = [
  DAY_CLOSE_SOURCE,
  PAYOUT_SOURCE,
  LEDGER_FIXED_ENTRY_SOURCE,
  LEDGER_FIXED_ASSET_SOURCE,
  YEAR_END_SOURCE,
  STOCK_SOURCE,
  MONTH_CLOSE_SOURCE,
];

const DRAWER = { accountCode: "cash", subAccountCode: "drawer" } as const;
const SAFE = { accountCode: "cash", subAccountCode: "safe" } as const;
const OVER_SHORT = "cash_over_short";

const COMMERCE_UNAVAILABLE: BooksFailure = {
  code: "commerce_unavailable",
  status: 503,
};

type CloseScope = BooksScope & Readonly<{ env: Env }>;

type Bound = Readonly<{
  ledger: LedgerClient;
  booksId: string;
  state: SetUpState;
}>;

/** What the close posts, beside its view. */
type ClosePlan = Readonly<{
  view: BooksMonthCloseView;
  missingDays: readonly CommerceShopDayCloseV1[];
  /** The count less the books of 現金 (金庫); 0 when it posts nothing. */
  safeDifference: number;
  proof: LedgerCloseProof;
}>;

/** The checks of a month and the entries that its close would post. */
export async function readMonthClose(
  scope: CloseScope,
  input: Readonly<{ month: string; now: number }>,
): Promise<BooksResult<BooksMonthCloseView>> {
  const bound = await bind(scope);
  if (!bound.ok) return bound;
  const plan = await planClose(scope, bound.value, input, null);
  return plan.ok ? { ok: true, value: plan.value.view } : plan;
}

/**
 * Closes a month when its checks pass, else answers the checks that fail
 * and changes nothing. A repeat of a finished close answers the closed
 * month.
 */
export async function closeMonth(
  scope: CloseScope,
  input: Readonly<{
    month: string;
    userId: string;
    now: number;
    request: BooksMonthCloseRequest;
  }>,
): Promise<BooksResult<BooksMonthCloseResult>> {
  const bound = await bind(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const { month } = input;
  const actor = personActor(input.userId);
  const refusedWith = async (): Promise<BooksResult<BooksMonthCloseResult>> => {
    const again = await planClose(scope, bound.value, input, input.request);
    return again.ok
      ? { ok: true, value: { outcome: "refused", close: again.value.view } }
      : again;
  };
  const begun = await ledger.beginClose(booksId, month, {
    sourceKinds: CLOSE_SOURCE_KINDS,
    actor,
  });
  if (!begun.ok) {
    // A month that has not ended, or an earlier month that is open: the
    // checks say which.
    if (begun.code === "period_not_open" || begun.code === "period_not_ended")
      return refusedWith();
    return { ok: false, error: failure(begun) };
  }
  if (begun.value.state === "closed") {
    const closed = await planClose(scope, bound.value, input, null);
    return closed.ok
      ? { ok: true, value: { outcome: "closed", close: closed.value.view } }
      : closed;
  }
  const plan = await planClose(scope, bound.value, input, input.request);
  if (!plan.ok) return plan;
  if (plan.value.view.checks.some((check) => check.state === "fail")) {
    const stopped = await ledger.stopClose(booksId, month, { actor });
    if (!stopped.ok) return { ok: false, error: failure(stopped) };
    return { ok: true, value: { outcome: "refused", close: plan.value.view } };
  }
  const posted = await postCloseEntries(scope, bound.value, {
    ...input,
    plan: plan.value,
  });
  if (!posted.ok) return posted;
  const finished = await ledger.finishClose(booksId, month, {
    proof: plan.value.proof,
    actor,
  });
  if (!finished.ok) {
    if (finished.code !== "close_proof_mismatch")
      return { ok: false, error: failure(finished) };
    // The books moved between the checks and the posts: the close stops,
    // and the checks show the figure that differs.
    const stopped = await ledger.stopClose(booksId, month, { actor });
    if (!stopped.ok) return { ok: false, error: failure(stopped) };
    return refusedWith();
  }
  const closed = await planClose(scope, bound.value, input, null);
  return closed.ok
    ? { ok: true, value: { outcome: "closed", close: closed.value.view } }
    : closed;
}

async function bind(scope: BooksScope): Promise<BooksResult<Bound>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  return { ok: true, value: { ledger, booksId, state: state.value } };
}

/** Posts the entries of the close, each under its own source. */
async function postCloseEntries(
  scope: CloseScope,
  bound: Bound,
  input: Readonly<{
    month: string;
    userId: string;
    now: number;
    request: BooksMonthCloseRequest;
    plan: ClosePlan;
  }>,
): Promise<BooksResult<true>> {
  const { month, userId, plan } = input;
  for (const close of plan.missingDays) {
    const day = await postMissingDay(scope, close);
    if (!day.ok) return { ok: false, error: UNAVAILABLE };
  }
  const payouts = await postMonthPayouts(scope, { userId, month });
  if (!payouts.ok) return payouts;
  const fixed = await postMonthFixedEntries(scope, { userId, month });
  if (!fixed.ok) return fixed;
  const year = ledgerBusinessYear(bound.state.books, month);
  if (year.lastMonth === month) {
    const writeOff = await postYearWriteOff(scope, { userId, year: year.year });
    if (!writeOff.ok) return writeOff;
    // Then the taxes of the year, which the write-off changes.
    const taxes = await postYearTaxEntries(scope, { userId, year: year.year });
    if (!taxes.ok) return taxes;
  }
  const stock = await postMonthStock(scope, {
    month,
    env: scope.env,
    actor: personActor(userId),
    now: input.now,
  });
  if (!stock.ok) return stock;
  if (plan.safeDifference !== 0) {
    const amount = Math.abs(plan.safeDifference);
    const short = plan.safeDifference < 0;
    const safe = await bound.ledger.post(bound.booksId, {
      bookDate: ledgerLastDay(month),
      source: {
        kind: MONTH_CLOSE_SOURCE,
        id: `${month}.safe.${input.request.safeCount}`,
      },
      memo: `金庫の過不足 ${month}`,
      actor: personActor(userId),
      lines: [
        { accountCode: OVER_SHORT, side: short ? "debit" : "credit", amount },
        { ...SAFE, side: short ? "credit" : "debit", amount },
      ],
    });
    if (!safe.ok) return { ok: false, error: failure(safe) };
  }
  return { ok: true, value: true };
}

/**
 * The view of the close of a month: for a month that is open or closing,
 * its checks and the entries that its close would post, with the safe count
 * of `request` (none for a read); for a closed month, its proof.
 */
async function planClose(
  scope: CloseScope,
  bound: Bound,
  input: Readonly<{ month: string; now: number }>,
  request: BooksMonthCloseRequest | null,
): Promise<BooksResult<ClosePlan>> {
  const { ledger, booksId, state } = bound;
  const { month } = input;
  const closesFrom = `${ledgerNextMonth(month)}-01`;
  const today = ledgerLocalDate(
    new Date(input.now).toISOString(),
    state.timeZone,
  );
  const base: Omit<BooksMonthCloseView, "state"> = {
    month,
    closesFrom,
    checks: [],
    posts: [],
    safeBalance: 0,
    closedAt: null,
    closedBy: null,
    proof: null,
  };
  const empty = { missingDays: [], safeDifference: 0 } as const;
  const noProof: LedgerCloseProof = { balances: [], checks: [] };
  if (month >= today.slice(0, 7))
    return {
      ok: true,
      value: {
        ...empty,
        proof: noProof,
        view: { ...base, state: "not_ended" },
      },
    };
  const period = await ledger.readPeriod(booksId, month);
  if (!period.ok) return { ok: false, error: failure(period) };
  const balanceOf = balances(period.value);
  if (period.value.state === "closed")
    return {
      ok: true,
      value: {
        ...empty,
        proof: noProof,
        view: {
          ...base,
          state: "closed",
          safeBalance: balanceOf(SAFE.accountCode, SAFE.subAccountCode),
          closedAt: period.value.closedAt,
          closedBy: period.value.closedBy,
          proof: period.value.proof,
        },
      },
    };

  const facts = await readFacts(scope, bound, month);
  if (!facts.ok) return facts;
  const { closes, openSalesDates, dayIds, drafts, periods } = facts.value;
  const lastDay = ledgerLastDay(month);
  const checks: BooksMonthCloseCheck[] = [];
  const posts: BooksMonthClosePost[] = [];
  const check = (
    code: BooksMonthCloseCheckCode,
    stateOf: BooksMonthCloseCheck["state"],
    facts: Partial<Omit<BooksMonthCloseCheck, "code" | "state">> = {},
  ) =>
    checks.push({
      code,
      state: stateOf,
      dates: [],
      month: null,
      count: null,
      books: null,
      expected: null,
      ...facts,
    });

  // The months before it.
  const earlier = periods
    .filter((each) => each.month < month && each.state !== "closed")
    .map((each) => each.month)
    .sort()[0];
  check("earlier", earlier === undefined ? "ok" : "fail", {
    month: earlier ?? null,
  });

  // The opening entry.
  const openingId = state.books.openingEntryId;
  const opening =
    openingId === null ? null : await ledger.readEntry(booksId, openingId);
  if (opening !== null && !opening.ok)
    return { ok: false, error: failure(opening) };
  check("opening", opening === null ? "fail" : "ok", {
    dates: opening === null ? [] : [opening.value.bookDate],
    books: opening === null ? null : debitTotal(opening.value.lines),
  });

  // Each day with sales has a close. The engine closes a day only at the
  // time of its command, so the month close cannot close an ended day.
  check("days", openSalesDates.length === 0 ? "ok" : "fail", {
    dates: [...openSalesDates],
    count: closes.length,
  });

  // Each closed day has its entry, or a row that waits; a day with neither
  // posts now, as its delivery would have.
  const draftSources = new Set(
    drafts
      .filter((draft) => draft.source.kind === DAY_CLOSE_SOURCE)
      .map((draft) => draft.source.id),
  );
  const missing = closes.filter(
    (close) => !dayIds.has(close.closeId) && !draftSources.has(close.closeId),
  );
  const missingLines = missing.map((close) => ({
    close,
    lines: closedDayLines(close, state),
  }));
  const cannotPost = missingLines.filter((each) => each.lines === null);
  check("day_entries", cannotPost.length === 0 ? "ok" : "fail", {
    dates: (cannotPost.length === 0 ? missingLines : cannotPost).map(
      (each) => each.close.businessDate,
    ),
    count: missing.length,
  });
  const planned: LedgerLineInput[] = [];
  for (const { close, lines } of missingLines) {
    if (lines === null) continue;
    planned.push(...lines);
    posts.push({
      kind: "day",
      bookDate: close.businessDate,
      memo: `日計 ${close.businessDate}`,
      amount: debitTotal(lines),
    });
  }

  // The payouts, the fixed entries and the stock that the close posts.
  const payouts = await readMonthPayouts(
    { ...scope, ledger, booksId, currency: state.books.currency },
    month,
  );
  if (!payouts.ok) return payouts;
  const payoutsWaiting = payouts.value.pending.filter(
    (each) => !payoutPostsItself(each.entry),
  ).length;
  for (const { payout } of payouts.value.pending)
    posts.push({
      kind: "payout",
      bookDate: payout.arrivalDate,
      memo: payoutMemo(payout),
      amount: Math.abs(payout.amount.amountMinor),
    });
  const fixed = await ledger.listFixedEntries(booksId);
  if (!fixed.ok) return { ok: false, error: failure(fixed) };
  const fixedIds = await sourceIdsOfMonth(ledger, booksId, {
    month,
    sourceKind: LEDGER_FIXED_ENTRY_SOURCE,
  });
  if (!(fixedIds instanceof Set)) return fixedIds;
  for (const each of fixed.value.fixedEntries) {
    const due = ledgerFixedEntryPlan(each, month);
    const source = ledgerFixedEntrySource(each.fixedEntryId, month);
    if (due === undefined || fixedIds.has(source.id)) continue;
    posts.push({
      kind: "fixed_entry",
      bookDate: due.bookDate,
      memo: each.memo,
      amount: debitTotal(due.lines),
    });
  }
  // The last month of a business year also posts the write-off of each
  // asset that has none yet, at its limit (Plan 113). A person who takes
  // less posts it on the Assets sheet before the close.
  const year = ledgerBusinessYear(bound.state.books, month);
  if (year.lastMonth === month) {
    const [assets, writeOff] = await Promise.all([
      ledger.listFixedAssets(booksId),
      ledger.readDepreciation(booksId, year.year),
    ]);
    if (!assets.ok) return { ok: false, error: failure(assets) };
    if (!writeOff.ok) return { ok: false, error: failure(writeOff) };
    for (const row of writeOff.value.rows) {
      if (row.limit === 0 || row.posted !== null) continue;
      posts.push({
        kind: "write_off",
        bookDate: lastDay,
        memo:
          assets.value.fixedAssets.find((each) => each.assetId === row.assetId)
            ?.name ?? "",
        amount: row.limit,
      });
    }
    // The taxes of the year follow the write-off; the close calculates
    // them then, from the books as they are after its other entries.
    posts.push({
      kind: "year_tax",
      bookDate: lastDay,
      memo: `決算整理: 消費税等、法人税等 ${year.year}`,
      amount: null,
    });
  }
  const stock = await readMonthStock(scope, month);
  if (!stock.ok) return stock;
  if (stock.value.entries.length === 0)
    posts.push({
      kind: "stock",
      bookDate: lastDay,
      memo: `期末棚卸高 ${month}`,
      amount: null,
    });

  // Nothing waits: no row of the month, no entry of the close that would
  // wait, and no payout whose entries the engine has not read yet.
  const waiting = drafts.length + payoutsWaiting + payouts.value.unread;
  check("nothing_waits", waiting === 0 ? "ok" : "fail", { count: waiting });

  // 現金 (レジ) holds the next float of the last close of the month.
  const after = (account: string, sub: string | null) =>
    balanceOf(account, sub) + plannedBalance(planned, account, sub);
  const drawer = after(DRAWER.accountCode, DRAWER.subAccountCode);
  const lastClose = closes.at(-1);
  const float = lastClose?.nextFloat.amountMinor ?? null;
  check("drawer", float === null ? "todo" : float === drawer ? "ok" : "fail", {
    dates: lastClose === undefined ? [] : [lastClose.businessDate],
    books: drawer,
    expected: float,
  });

  // 現金 (金庫) holds the cash that the admin counts.
  const safe = after(SAFE.accountCode, SAFE.subAccountCode);
  const count = request?.safeCount ?? null;
  const difference = count === null ? 0 : count - safe;
  const postsDifference = difference !== 0 && request?.postSafeDifference;
  check(
    "safe",
    count === null
      ? "todo"
      : difference === 0 || postsDifference
        ? "ok"
        : "fail",
    { books: safe, expected: count },
  );
  if (postsDifference)
    posts.push({
      kind: "safe_difference",
      bookDate: lastDay,
      memo: `金庫の過不足 ${month}`,
      amount: Math.abs(difference),
    });
  // The close empties 現金過不足 into 雑収入 or 雑損失.
  const overShort =
    after(OVER_SHORT, null) - (postsDifference ? difference : 0);
  if (overShort !== 0)
    posts.push({
      kind: "cash_over_short",
      bookDate: lastDay,
      memo: "現金過不足の振替",
      amount: Math.abs(overShort),
    });

  // The statements come with part 2.
  check("bank", "todo");
  check("cards", "todo");

  const proof: LedgerCloseProof = {
    balances: [
      ...(float === null
        ? []
        : [{ ...DRAWER, balance: float, basis: "next_float" }]),
      ...(count === null
        ? []
        : [{ ...SAFE, balance: count, basis: "counted" }]),
    ],
    checks: checks.map((each) => ({
      code: each.code,
      state: each.state === "ok" ? "ok" : "todo",
      detail: checkDetail(each),
    })),
  };
  return {
    ok: true,
    value: {
      missingDays: missingLines
        .filter((each) => each.lines !== null)
        .map((each) => each.close),
      safeDifference: postsDifference ? difference : 0,
      proof,
      view: {
        ...base,
        state: period.value.state,
        checks,
        posts,
        safeBalance: safe,
      },
    },
  };
}

/** The reads of the checks: the shop days, the entries of the days, the rows, the months. */
async function readFacts(scope: CloseScope, bound: Bound, month: string) {
  const { ledger, booksId, state } = bound;
  const days = await booksShopDays.use()({
    env: scope.env,
    db: scope.db,
    organisationId: scope.organisationId,
    from: `${month}-01`,
    to: ledgerLastDay(month),
    start: ledgerMonthStart(month, state.timeZone),
    end: ledgerMonthStart(ledgerNextMonth(month), state.timeZone),
    timeZone: state.timeZone,
  });
  if (!days.ok) return { ok: false as const, error: COMMERCE_UNAVAILABLE };
  const dayIds = await sourceIdsOfMonth(ledger, booksId, {
    month,
    sourceKind: DAY_CLOSE_SOURCE,
  });
  if (!(dayIds instanceof Set)) return dayIds;
  const drafts = await ledger.listDrafts(booksId, { month });
  if (!drafts.ok) return { ok: false as const, error: failure(drafts) };
  const periods = await ledger.listPeriods(booksId);
  if (!periods.ok) return { ok: false as const, error: failure(periods) };
  return {
    ok: true as const,
    value: {
      closes: days.value?.closes ?? [],
      openSalesDates: days.value?.openSalesDates ?? [],
      dayIds,
      drafts: drafts.value.drafts,
      periods: periods.value.periods,
    },
  };
}

/** The balance of an account at the month end; a null sub-account is the whole account. */
function balances(period: LedgerPeriodRead) {
  return (accountCode: string, subAccountCode: string | null) =>
    period.balances
      .filter(
        (each) =>
          each.accountCode === accountCode &&
          (subAccountCode === null || each.subAccountCode === subAccountCode),
      )
      .reduce((sum, each) => sum + each.balance, 0);
}

/** The debit balance that planned lines add to an account. */
function plannedBalance(
  lines: readonly LedgerLineInput[],
  accountCode: string,
  subAccountCode: string | null,
): number {
  return lines
    .filter(
      (line) =>
        line.accountCode === accountCode &&
        (subAccountCode === null || line.subAccountCode === subAccountCode),
    )
    .reduce(
      (sum, line) => sum + (line.side === "debit" ? line.amount : -line.amount),
      0,
    );
}

function debitTotal(
  lines: readonly Pick<LedgerLineInput, "side" | "amount">[],
): number {
  return lines
    .filter((line) => line.side === "debit")
    .reduce((sum, line) => sum + line.amount, 0);
}

/** The facts of a check in a few words, for the proof that the month keeps. */
function checkDetail(check: BooksMonthCloseCheck): string {
  return [
    check.dates.length === 0 ? null : `dates ${check.dates.join(", ")}`,
    check.month === null ? null : `month ${check.month}`,
    check.count === null ? null : `count ${check.count}`,
    check.books === null ? null : `books ${check.books}`,
    check.expected === null ? null : `expected ${check.expected}`,
  ]
    .filter((part) => part !== null)
    .join("; ");
}
