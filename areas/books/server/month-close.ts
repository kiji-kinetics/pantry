// The month close (Plan 110 phase 7, part 1). An admin or the owner closes
// a month that has ended, after the months before it. The engine keeps the
// close as a lock (`ledger_period`): `begin_close` moves the month to
// `closing`, where it takes only the entries of the close; `finish_close`
// closes it with the proof; `stop_close` opens it again.
//
// The close, in this order:
//   1. begin_close, with the source kinds of the entries of the close;
//   2. the missing clearing links of the month's payouts (paid-days.ts),
//      then the checks, read inside the lock: the opening entry, the shop days of
//      the month (Commerce, through the port `booksShopDays`), the closed
//      days with no entry, the rows that wait, the balances outside the
//      sub-accounts of an account, 現金 (レジ) against the next
//      float of the last close, 現金 (金庫) against the admin's count, each
//      bank account against the closing balance of its statement and each
//      card against its statement on its closing day (part 2). A missing
//      statement is not checked yet; a difference fails with both figures;
//   3. a check that fails: stop_close. Nothing is posted, because the
//      checks run on the plan of the entries before any post;
//   4. else the entries of the close: each closed day with no entry, the
//      payouts, the fixed entries, the month-end stock and the difference of
//      the safe; the lines of the statements that the fixed entries prove
//      match them; then finish_close with the proof, where the engine checks
//      each figure (the statements' too) against its books and empties
//      現金過不足.
// Each close is one attempt with its own key, which the closing month holds:
// a second close at the same time is refused, and only the attempt finishes
// or stops the close. Each failure after the begin (a post, a read, a
// refused finish) stops the close, so the month opens again; the entries of
// the close that posted stay, because an entry never changes, and the next
// close finds them by their sources, so it posts nothing twice. The engine
// finishes no close while a row of the month waits.
// Nothing here writes Pantry D1, and nothing runs by itself: a person or
// the agent starts each close.
import type { CommerceShopDayCloseV1 } from "@kiji-kinetics/commerce-contracts/records/api-shop-day";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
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
  ledgerPreviousMonth,
  type LedgerCloseProof,
  type LedgerStatementAccount,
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
  allEntries,
  failure,
  personActor,
  postableLines,
  sourceIdsOfMonth,
  type BooksFailure,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { STOCK_SOURCE, postMonthStock, readMonthStock } from "./month-stock";
import { PAYOUT_SOURCE, clearMonthPayouts } from "./paid-days";
import {
  payoutMemo,
  payoutPostsItself,
  postMonthPayouts,
  readMonthPayouts,
} from "./payouts";
import { bindSetUpBooks, type SetUpBooks } from "./receipts";
import { matchMonthStatements, readStatementAccounts } from "./statements";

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

type Bound = SetUpBooks;

/** What the close posts, beside its view. */
type ClosePlan = Readonly<{
  view: BooksMonthCloseView;
  missingDays: readonly CommerceShopDayCloseV1[];
  /** The count less the books of 現金 (金庫); 0 when it posts nothing. */
  safeDifference: number;
  proof: LedgerCloseProof;
}>;

/**
 * The checks of a month and the entries that its close would post. With the
 * count of the safe, the safe check and the entries are those of a close
 * with that count.
 */
export async function readMonthClose(
  scope: CloseScope,
  input: Readonly<{
    month: string;
    now: number;
    request?: BooksMonthCloseRequest;
  }>,
): Promise<BooksResult<BooksMonthCloseView>> {
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  const plan = await planClose(
    scope,
    bound.value,
    input,
    input.request ?? null,
  );
  return plan.ok ? { ok: true, value: plan.value.view } : plan;
}

/**
 * Closes a month when its checks pass, else answers the checks that fail
 * and changes nothing. A repeat of a finished close answers the closed
 * month. The close is one attempt with its own key: the month holds it
 * while the attempt runs, and a second close of the month at the same time
 * is refused (`close_running`). Each way out of the lock but the finish
 * stops the close, so the month opens again.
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
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const { month } = input;
  const actor = personActor(input.userId);
  const closeId = `close_${crypto.randomUUID().replaceAll("-", "")}`;
  const refusedWith = async (
    postingStarted: boolean,
  ): Promise<BooksResult<BooksMonthCloseResult>> => {
    const again = await planClose(scope, bound.value, input, input.request);
    if (again.ok)
      return {
        ok: true,
        value: { outcome: "refused", postingStarted, close: again.value.view },
      };
    return postingStarted ? { ok: false, error: CLOSE_UNCONFIRMED } : again;
  };
  const begun = await ledger.beginClose(booksId, month, {
    sourceKinds: CLOSE_SOURCE_KINDS,
    closeId,
    actor,
  });
  if (!begun.ok) {
    // A month that has not ended, or an earlier month that is open: the
    // checks say which.
    if (begun.code === "period_not_open" || begun.code === "period_not_ended")
      return refusedWith(false);
    return { ok: false, error: failure(begun) };
  }
  // True from the step that posts the entries of the close. After it, a
  // failure does not mean that nothing changed: the caller must not say so.
  let postingStarted = false;
  if (begun.value.state !== "closed") {
    const attempt = await closeInLock(scope, bound.value, {
      ...input,
      closeId,
    });
    const { run } = attempt;
    postingStarted = attempt.postingStarted;
    if (!run.ok || run.value !== "closed") {
      const stopped = await ledger.stopClose(booksId, month, {
        closeId,
        actor,
      });
      if (postingStarted && (!stopped.ok || !run.ok))
        return { ok: false, error: CLOSE_UNCONFIRMED };
      if (!stopped.ok) return { ok: false, error: failure(stopped) };
      if (!run.ok) return run;
      const failed = run.value;
      return failed === "books_moved" || failed === "closed"
        ? refusedWith(postingStarted)
        : {
            ok: true,
            value: {
              outcome: "refused",
              postingStarted,
              close: { ...failed, state: stopped.value.state },
            },
          };
    }
  }
  const closed = await planClose(scope, bound.value, input, null);
  if (closed.ok)
    return {
      ok: true,
      value: { outcome: "closed", postingStarted, close: closed.value.view },
    };
  return postingStarted ? { ok: false, error: CLOSE_UNCONFIRMED } : closed;
}

/**
 * The failure of a close that stopped after its posting step started, or
 * whose end Kiji Pantry cannot read. Entries of the close are possibly in the
 * books, and the month is possibly closed: nobody may say "nothing changed".
 * A second close is safe: each attempt posts only what the books lack then.
 * The status is not 503: the page reads a 503 as "nothing changed".
 */
export const CLOSE_UNCONFIRMED: BooksFailure = {
  code: "books_close_unconfirmed",
  status: 409,
};

/**
 * The close inside the lock: `closed`, the view of the checks that fail,
 * `books_moved` when the engine refused the finish because the books moved
 * since the checks (a figure of the proof, or a row that waits), or a
 * failure. The caller stops each close that does not answer `closed`.
 * `postingStarted` says if the attempt reached the step that posts entries.
 */
async function closeInLock(
  scope: CloseScope,
  bound: Bound,
  input: Readonly<{
    month: string;
    userId: string;
    now: number;
    request: BooksMonthCloseRequest;
    closeId: string;
  }>,
): Promise<
  Readonly<{
    postingStarted: boolean;
    run: BooksResult<"closed" | "books_moved" | BooksMonthCloseView>;
  }>
> {
  const { ledger, booksId } = bound;
  const { month } = input;
  // A payout of the month whose link call failed once clears its days now:
  // with every link in place, this only reads.
  const cleared = await clearMonthPayouts({ ledger, booksId }, month);
  if (!cleared.ok) return { postingStarted: false, run: cleared };
  const plan = await planClose(scope, bound, input, input.request);
  if (!plan.ok) return { postingStarted: false, run: plan };
  if (plan.value.view.checks.some((check) => check.state === "fail"))
    return { postingStarted: false, run: { ok: true, value: plan.value.view } };
  const posted = await postCloseEntries(scope, bound, {
    ...input,
    plan: plan.value,
  });
  if (!posted.ok) return { postingStarted: true, run: posted };
  const finished = await ledger.finishClose(booksId, month, {
    proof: plan.value.proof,
    closeId: input.closeId,
    actor: personActor(input.userId),
  });
  if (finished.ok)
    return { postingStarted: true, run: { ok: true, value: "closed" } };
  // The books moved between the checks and the finish: the checks show the
  // figure that differs, or the row that waits.
  if (
    finished.code === "close_proof_mismatch" ||
    finished.code === "close_rows_waiting"
  )
    return { postingStarted: true, run: { ok: true, value: "books_moved" } };
  return { postingStarted: true, run: { ok: false, error: failure(finished) } };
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
    closeId: string;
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
  const stock = await postMonthStock(scope, {
    month,
    env: scope.env,
    actor: personActor(userId),
    now: input.now,
  });
  if (!stock.ok) return stock;
  // The bank lines of the fixed entries match the entries that posted now.
  const matched = await matchMonthStatements(scope, { userId, month });
  if (!matched.ok) return matched;
  if (plan.safeDifference !== 0) {
    const amount = Math.abs(plan.safeDifference);
    const short = plan.safeDifference < 0;
    const safe = await bound.ledger.post(bound.booksId, {
      bookDate: ledgerLastDay(month),
      source: {
        kind: MONTH_CLOSE_SOURCE,
        // One key for each attempt: an attempt after a stop posts what the
        // books lack then, under its own key.
        id: `${month}.safe.${input.closeId}`,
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
  // The last month of a business year: 現金過不足 to 雑収入 or 雑損失 (the
  // finish of the close empties it, but after the taxes), the write-off,
  // then the taxes of the year. The taxes come after each entry that
  // changes the profit (the stock, the safe and drawer differences and the
  // write-off), so they are the taxes of the books that the close keeps.
  const year = ledgerBusinessYear(bound.state.books, month);
  if (year.lastMonth === month) {
    const emptied = await bound.ledger.emptyTemporaryAccounts(
      bound.booksId,
      month,
      { closeId: input.closeId, actor: personActor(userId) },
    );
    if (!emptied.ok) return { ok: false, error: failure(emptied) };
    const writeOff = await postYearWriteOff(scope, { userId, year: year.year });
    if (!writeOff.ok) return writeOff;
    const taxes = await postYearTaxEntries(scope, { userId, year: year.year });
    if (!taxes.ok) return taxes;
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
      account: null,
      accountCode: null,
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
    {
      ...scope,
      ledger,
      booksId,
      currency: state.books.currency,
      accounts: state.accounts,
    },
    month,
  );
  if (!payouts.ok) return payouts;
  const payoutsWaiting = payouts.value.pending.filter(
    (each) => !payoutPostsItself(each.entry),
  ).length;
  for (const { entry } of payouts.value.pending)
    if (payoutPostsItself(entry))
      planned.push(...(postableLines(entry.lines) ?? []));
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
    planned.push(...due.lines);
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

  // The debit balance of an account after the entries of the close.
  const after = (account: string, filter: SubAccountFilter) =>
    balanceOf(account, filter) + plannedBalance(planned, account, filter);

  // Each asset and liability with two or more sub-accounts holds no balance
  // outside them: else its sub-accounts do not add up to it, and a check by
  // sub-account (the drawer, a bank) misses that balance. With one
  // sub-account, the account and it are one place. Only cash in no place
  // stops the close: the drawer and the safe count each yen. Elsewhere a
  // balance outside the sub-accounts can be right (未払金 of a bill with no
  // card), or the setup made it (the opening balance of 普通預金 comes before
  // its bank accounts), so the check shows it and the close goes on.
  const outside = state.accounts.flatMap((account) => {
    if (
      (account.kind !== "asset" && account.kind !== "liability") ||
      account.subAccounts.length < 2
    )
      return [];
    const debit = after(account.code, NO_SUB_ACCOUNT);
    const balance = account.normalSide === "debit" ? debit : -debit;
    const places = account.subAccounts.some((sub) => sub.role === "cash_place");
    return balance === 0
      ? []
      : [{ accountCode: account.code, balance, stops: places }];
  });
  if (outside.length === 0) check("sub_accounts", "ok");
  for (const each of outside)
    check("sub_accounts", each.stops ? "fail" : "todo", {
      accountCode: each.accountCode,
      books: each.balance,
    });

  // 現金 (レジ) holds the next float of the last close of the month.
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

  // Each bank account and card against its statement.
  const statements = await statementChecks(bound, {
    month,
    after,
    single: (kind) =>
      facts.value.statementAccounts.filter((each) => each.kind === kind)
        .length === 1,
    accounts: facts.value.statementAccounts,
  });
  if (!statements.ok) return statements;
  for (const kind of ["bank", "cards"] as const) {
    const rows = statements.value.checks.filter((each) => each.code === kind);
    if (rows.length === 0) check(kind, "todo");
    else checks.push(...rows);
  }

  const proof: LedgerCloseProof = {
    balances: [
      ...(float === null
        ? []
        : [{ ...DRAWER, balance: float, basis: "next_float" }]),
      ...(count === null
        ? []
        : [{ ...SAFE, balance: count, basis: "counted" }]),
      ...statements.value.figures,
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
  const statementAccounts = await readStatementAccounts(ledger, booksId);
  if (!statementAccounts.ok) return statementAccounts;
  return {
    ok: true as const,
    value: {
      statementAccounts: statementAccounts.value,
      closes: days.value?.closes ?? [],
      openSalesDates: days.value?.openSalesDates ?? [],
      dayIds,
      drafts: drafts.value.drafts,
      periods: periods.value.periods,
    },
  };
}

/** The lines of an account that name no sub-account. */
const NO_SUB_ACCOUNT = Symbol("no sub-account");

/**
 * Which lines of an account a balance counts: null is the whole account,
 * NO_SUB_ACCOUNT the lines that name no sub-account, else one sub-account.
 */
type SubAccountFilter = string | null | typeof NO_SUB_ACCOUNT;

function inSubAccount(
  line: Readonly<{ subAccountCode?: string | null }>,
  filter: SubAccountFilter,
): boolean {
  if (filter === null) return true;
  if (filter === NO_SUB_ACCOUNT) return (line.subAccountCode ?? null) === null;
  return line.subAccountCode === filter;
}

/** The debit balance of an account at the month end. */
function balances(period: LedgerPeriodRead) {
  return (accountCode: string, filter: SubAccountFilter) =>
    period.balances
      .filter(
        (each) =>
          each.accountCode === accountCode && inSubAccount(each, filter),
      )
      .reduce((sum, each) => sum + each.balance, 0);
}

/** The debit balance that planned lines add to an account. */
function plannedBalance(
  lines: readonly LedgerLineInput[],
  accountCode: string,
  filter: SubAccountFilter,
): number {
  return lines
    .filter(
      (line) => line.accountCode === accountCode && inSubAccount(line, filter),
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

/**
 * The check of each bank account and card against its statement of the
 * month, and the figures of the proof: a bank account at the month end (the
 * whole of 普通預金 when the shop has one bank account, so that a line with
 * no sub-account counts), a card on its closing day. A month with no file
 * of an account is not checked yet.
 */
async function statementChecks(
  bound: Bound,
  input: Readonly<{
    month: string;
    after: (account: string, sub: string | null) => number;
    single: (kind: "bank" | "card") => boolean;
    accounts: readonly LedgerStatementAccount[];
  }>,
): Promise<
  BooksResult<
    Readonly<{
      checks: BooksMonthCloseCheck[];
      figures: LedgerCloseProof["balances"][number][];
    }>
  >
> {
  const { ledger, booksId, state } = bound;
  const checks: BooksMonthCloseCheck[] = [];
  const figures: LedgerCloseProof["balances"][number][] = [];
  for (const account of input.accounts) {
    const statement = await ledger.listStatementLines(booksId, {
      accountCode: account.accountCode,
      subAccountCode: account.subAccountCode,
      month: input.month,
    });
    if (!statement.ok) return { ok: false, error: failure(statement) };
    const to = statement.value.to!;
    const sub =
      account.kind === "bank" && input.single("bank")
        ? null
        : account.subAccountCode;
    // A card's books figure is what the cycle charged: its statement bills
    // the cycle only, while 未払金 still owes the cycle before until its
    // payment day in the next month.
    const card =
      account.kind === "card"
        ? await cardCycle(bound, {
            ...account,
            from: statement.value.from!,
            to,
            payers: new Set([
              "cash",
              ...input.accounts
                .filter((each) => each.kind === "bank")
                .map((each) => each.accountCode),
            ]),
          })
        : null;
    if (card !== null && !card.ok) return card;
    const books =
      card === null
        ? input.after(account.accountCode, sub)
        : card.value.charged;
    const expected =
      statement.value.imports.length === 0
        ? null
        : statement.value.closingBalance;
    const named = state.accounts
      .find((each) => each.code === account.accountCode)
      ?.subAccounts.find((each) => each.code === account.subAccountCode);
    checks.push({
      code: account.kind === "bank" ? "bank" : "cards",
      state: expected === null ? "todo" : expected === books ? "ok" : "fail",
      dates: [to],
      month: null,
      count: statement.value.lines.length,
      books,
      expected,
      account: {
        subAccountCode: account.subAccountCode,
        nameJa: named?.nameJa ?? account.subAccountCode,
        nameEn: named?.nameEn ?? account.subAccountCode,
      },
      accountCode: null,
    });
    if (expected !== null && expected === books)
      figures.push(
        account.kind === "bank"
          ? {
              accountCode: account.accountCode,
              subAccountCode: sub,
              balance: expected,
              basis: "statement",
            }
          : {
              accountCode: account.accountCode,
              subAccountCode: account.subAccountCode,
              balance: card!.value.balance,
              basis: "statement",
              date: to,
            },
      );
  }
  return { ok: true, value: { checks, figures } };
}

/**
 * The figures of a card for the cycle of its statement: what the cycle
 * charged (its credit lines less its refunds between `from` and `to`, not
 * the payments of a bank account or of cash), and its balance on the debit
 * side at the end of `to`, which the proof keeps.
 */
async function cardCycle(
  bound: Bound,
  input: Readonly<{
    accountCode: string;
    subAccountCode: string;
    from: string;
    to: string;
    payers: ReadonlySet<string>;
  }>,
): Promise<BooksResult<Readonly<{ charged: number; balance: number }>>> {
  const { ledger, booksId, state } = bound;
  const month = input.to.slice(0, 7);
  const before = ledgerPreviousMonth(month);
  let balance = 0;
  if (before >= state.books.firstMonth) {
    const period = await ledger.readPeriod(booksId, before);
    if (!period.ok) return { ok: false, error: failure(period) };
    balance = balances(period.value)(input.accountCode, input.subAccountCode);
  }
  let charged = 0;
  for (const each of new Set([input.from.slice(0, 7), month])) {
    const entries = await allEntries(ledger, booksId, {
      month: each,
      accountCode: input.accountCode,
    });
    if (!entries.ok) return entries;
    for (const entry of entries.value.entries) {
      const paid = entry.lines.some(
        (line) => line.side === "credit" && input.payers.has(line.accountCode),
      );
      for (const line of entry.lines) {
        if (
          line.accountCode !== input.accountCode ||
          line.subAccountCode !== input.subAccountCode
        )
          continue;
        const debit = line.side === "debit" ? line.amount : -line.amount;
        if (each === month && entry.bookDate <= input.to) balance += debit;
        const inCycle =
          entry.bookDate >= input.from && entry.bookDate <= input.to;
        if (inCycle && !(paid && line.side === "debit")) charged -= debit;
      }
    }
  }
  return { ok: true, value: { charged, balance } };
}

/** The facts of a check in a few words, for the proof that the month keeps. */
function checkDetail(check: BooksMonthCloseCheck): string {
  return [
    check.account === null ? null : `account ${check.account.subAccountCode}`,
    check.accountCode === null ? null : `account ${check.accountCode}`,
    check.dates.length === 0 ? null : `dates ${check.dates.join(", ")}`,
    check.month === null ? null : `month ${check.month}`,
    check.count === null ? null : `count ${check.count}`,
    check.books === null ? null : `books ${check.books}`,
    check.expected === null ? null : `expected ${check.expected}`,
  ]
    .filter((part) => part !== null)
    .join("; ");
}
