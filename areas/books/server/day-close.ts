// A closed day of the shop in the books (Plan 110 phase 2). The commerce
// engine keeps the close: the window, the summary of the day and the cash
// count. The feed drain puts the close id on the event queue, and this posts
// the day as one entry, with the close id as its source: a second delivery
// writes nothing. Books never refuses a delivery. A day that it cannot post
// by itself becomes a row that waits, with the checks that failed. A call
// that the ledger engine or the commerce engine does not answer is retried.
//
// The entry of one day (section 2 of the plan):
//   sales       現金 (レジ), 売掛金 of each provider and of bank transfers,
//               前受金 for a gift card or store credit / 売上高 of each
//               channel and rate, with the tax of each receipt (積上げ);
//               shipping at 10%; an export sale and its shipping as 輸出免税;
//               duty and the foreign tax of an export to 預り金
//   refunds     売上高 at the return category of the rate, with the tax of
//               the refunded lines / the tender
//   disputes    未収入金 / 売掛金 of the provider when one opens, the other
//               way when the shop wins it; a lost one credits 未収入金 and
//               waits for the person to choose the account of the loss
//   no order    売掛金 of the provider / 預り金 for a capture with no order,
//               the other way when it is refunded; one placed by hand debits
//               預り金 and waits for the person to place its money
//   cash count  現金過不足 against 現金 (レジ)
//   paid out    仮払金 / 現金 (レジ), until a receipt or "No receipt" posts it
//   to the safe 現金 (金庫) / 現金 (レジ): the counted cash less the next float
//
// The entry moves 現金 (レジ) from the float that the day started with to
// the next float. So the first day in the books needs the books to hold its
// opening float in 現金 (レジ), from the opening entry. When they do not,
// the day waits with a line of the difference, whose other account the
// person chooses: where the float came from, or where the money went. A day
// is the first only when the shop has no close before it since the first
// month of the books: a day that the shop closed before the books existed
// starts the books, and the month close posts it.
import type {
  CommerceShopDayCloseV1,
  CommerceShopDayRatePercent,
  CommerceShopDayTender,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-day";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { LedgerClient, LedgerResult } from "@kiji-kinetics/ledger-client";
import type {
  LedgerActor,
  LedgerDraft,
  LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";
import {
  booksReason,
  type BooksDayCloseCheck,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import type { BooksDayCloseIntake } from "@kiji-kinetics/area-books-contract/server/day-close-queue";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

import { booksChanged } from "./actors/books-collaboration-rooms";

import {
  UNAVAILABLE,
  boundLedger,
  ensureSubAccount,
  failure,
  postableLines,
  type BooksScope,
} from "./ledger-scope";
import { providerSubAccount, type SubAccount } from "./providers";
import { setUpState, type SetUpState } from "./receipts";

/** The source of the entry of a closed day; its id is the close id. */
export const DAY_CLOSE_SOURCE = "pantry.day_close";

/** The rule of Books that posts a closed day with no person. */
const DAY_CLOSE_ACTOR: LedgerActor = { kind: "app", id: "books.day_close" };

/**
 * The close of one day as the commerce engine keeps it, or null when the
 * engine has none with this id. Commerce owns the engine's client; the
 * Worker wires its read to this port, so Books imports no Commerce file.
 */
export type BooksShopDayClosePort = (
  input: CommerceReadScope & Readonly<{ closeId: string }>,
) => Promise<Result<CommerceShopDayCloseV1 | null, "commerce_unavailable">>;

export const booksShopDayClose = definePort<BooksShopDayClosePort>(
  "books_shop_day_close",
);

/**
 * The closes of the shop whose local date is from `from` to `to`, the
 * newest first, or null when the shop has no merchant. Books reads them
 * only for a day that can be the first in its books.
 */
export type BooksShopDayClosesPort = (
  input: CommerceReadScope & Readonly<{ from: string; to: string }>,
) => Promise<
  Result<readonly CommerceShopDayCloseV1[] | null, "commerce_unavailable">
>;

export const booksShopDayCloses = definePort<BooksShopDayClosesPort>(
  "books_shop_day_closes",
);

type CommerceReadScope = Readonly<{
  env: Env;
  db: OrganisationDatabase;
  organisationId: OrganisationId;
}>;

/** The scope of a day: the books, and the Worker env of a Commerce read. */
type DayScope = BooksScope & Readonly<{ env: Env }>;

/** What the books did with one closed day. */
type DayCloseOutcome =
  /** The entry of the day is in the books, now or before. */
  | "posted"
  /** The day waits for a person: a row with the checks that failed. */
  | "waiting"
  /**
   * The shop has no books, the engine has no such close, or the day is
   * before the first month of the books: the opening balances hold it.
   */
  | "skipped";

/**
 * The intake of a day that the shop closed, as the event queue gives it:
 * the books of the Organisation post the day that the engine keeps, and the
 * open Books pages hear of it (Plan 111).
 */
export const receiveClosedDay: BooksDayCloseIntake["postClosedDay"] = async ({
  env,
  message,
}) => {
  const { organisationId, closeId } = message;
  const execution = await OrganisationExecutionScope.resolve(
    env,
    organisationId,
  );
  if (!execution.ok) return { kind: "retry", code: "organisation_unavailable" };
  const db = execution.value.database;
  const posted = await postClosedDay(
    {
      env,
      db,
      organisationId,
      changed: (month) => booksChanged(env, organisationId, month),
    },
    () => booksShopDayClose.use()({ env, db, organisationId, closeId }),
  );
  return posted.ok
    ? { kind: "done", outcome: posted.value }
    : { kind: "retry", code: posted.error };
};

/**
 * The lines that a closed day posts by itself, or null when it would wait
 * for a person. The month close reads them before it posts a day that has
 * no entry. They leave out the first-day check: a first day whose float is
 * not in the books also fails the check of 現金 (レジ) of the close, which
 * then posts nothing.
 */
export function closedDayLines(
  close: CommerceShopDayCloseV1,
  books: SetUpState,
): readonly LedgerLineInput[] | null {
  const day = closedDayEntry(close, books, null);
  return day.checks.size === 0 ? postableLines(day.lines) : null;
}

/**
 * Posts a closed day that has no entry, such as a day that the queue gave
 * up on, as its delivery does: the month close calls it.
 */
export function postMissingDay(
  scope: DayScope,
  close: CommerceShopDayCloseV1,
): Promise<Result<DayCloseOutcome, string>> {
  return postClosedDay(scope, () =>
    Promise.resolve({ ok: true, value: close }),
  );
}

/** Posts one closed day. A failure is a call to retry. */
async function postClosedDay(
  scope: DayScope,
  readClose: () => Promise<
    Result<CommerceShopDayCloseV1 | null, "commerce_unavailable">
  >,
): Promise<Result<DayCloseOutcome, string>> {
  const bound = await boundLedger(scope);
  if (!bound.ok)
    return bound.error === UNAVAILABLE
      ? { ok: false, error: UNAVAILABLE.code }
      : { ok: true, value: "skipped" };
  const { ledger, booksId } = bound.value;
  const state = await setUpState(ledger, booksId);
  if (!state.ok)
    return state.error === UNAVAILABLE
      ? { ok: false, error: UNAVAILABLE.code }
      : { ok: true, value: "skipped" };
  const read = await readClose();
  if (!read.ok) return { ok: false, error: read.error };
  const close = read.value;
  if (close === null) return { ok: true, value: "skipped" };
  // The engine refuses a day before the books, also as a row: a retry would
  // never post it.
  if (close.businessDate < `${state.value.books.firstMonth}-01`)
    return { ok: true, value: "skipped" };
  const place = await placeInTheBooks(scope, {
    ledger,
    booksId,
    firstMonth: state.value.books.firstMonth,
    close,
  });
  if (!place.ok) return place;
  // A late delivery of a day that is in the books, by itself or through
  // its row: the first-day read below would now see the day itself.
  if (place.value === "posted") return { ok: true, value: "posted" };
  const day = closedDayEntry(close, state.value, place.value);
  for (const { accountCode, sub } of day.subAccounts) {
    const account = state.value.accounts.find(
      (each) => each.code === accountCode,
    );
    if (account === undefined) continue;
    const added = await ensureSubAccount(ledger, booksId, account, sub);
    if (!added.ok) return { ok: false, error: added.error.code };
  }
  const source = { kind: DAY_CLOSE_SOURCE, id: close.closeId };
  const memo = `日計 ${close.businessDate}`;
  const checks = [...day.checks];
  const postable = postableLines(day.lines);
  if (checks.length === 0 && postable !== null) {
    const posted = await ledger.post(booksId, {
      bookDate: close.businessDate,
      source,
      memo,
      actor: DAY_CLOSE_ACTOR,
      lines: postable,
    });
    if (posted.ok) return { ok: true, value: "posted" };
    // A person confirmed the row of this day already.
    if (posted.code === "source_conflict") return { ok: true, value: "posted" };
    const refused = failure(posted);
    if (refused === UNAVAILABLE) return { ok: false, error: refused.code };
    // The day has a row (waiting, confirmed or dismissed): the row decides,
    // and the draft below answers it.
    if (posted.code !== "draft_exists")
      checks.push(posted.code === "period_closed" ? "month_closed" : "posting");
  }
  const draft = {
    bookDate: close.businessDate,
    source,
    memo,
    actor: DAY_CLOSE_ACTOR,
    reason: booksReason("day_close", checks),
  };
  const created = await ledger.createDraft(booksId, {
    ...draft,
    lines: day.lines.map(({ accountCode, subAccountCode, ...line }) =>
      accountCode === null
        ? line
        : {
            ...line,
            accountCode,
            ...(subAccountCode === undefined ? {} : { subAccountCode }),
          },
    ),
  });
  // A delivery after a person decided the row answers what they did.
  if (created.ok)
    return { ok: true, value: DRAFT_OUTCOMES[created.value.state] };
  if (created.code === "draft_exists") return { ok: true, value: "waiting" };
  if (failure(created) === UNAVAILABLE)
    return { ok: false, error: UNAVAILABLE.code };
  // The engine refused the lines: the row waits with none for the person
  // to fill in, so the day is never lost.
  const bare = await ledger.createDraft(booksId, {
    ...draft,
    reason: booksReason("day_close", [...checks, "posting"]),
    lines: [{ side: "debit", memo }],
  });
  if (bare.ok || bare.code === "draft_exists")
    return { ok: true, value: "waiting" };
  return { ok: false, error: failure(bare).code };
}

/**
 * Where the day is in the books: `posted` when its entry is there; for the
 * first day in the books, the balance of 現金 (レジ) at the end of the day
 * before; null for a later day: it starts from the next float of the day
 * before. A day is later when the books hold another closed day (posted,
 * or a row that waits), or when the shop closed a day before it since the
 * first month of the books, which the books do not hold yet. A read that
 * the ledger engine refuses skips the first-day check.
 */
async function placeInTheBooks(
  scope: DayScope,
  input: Readonly<{
    ledger: LedgerClient;
    booksId: string;
    firstMonth: string;
    close: CommerceShopDayCloseV1;
  }>,
): Promise<Result<"posted" | number | null, string>> {
  const { ledger, booksId, close } = input;
  const fail = (refused: LedgerResult<unknown> & { ok: false }) =>
    failure(refused) === UNAVAILABLE
      ? ({ ok: false, error: UNAVAILABLE.code } as const)
      : ({ ok: true, value: null } as const);
  const own = await ledger.listEntries(booksId, {
    sourceKind: DAY_CLOSE_SOURCE,
    sourceId: close.closeId,
  });
  if (!own.ok) return fail(own);
  if (own.value.entries.length > 0) return { ok: true, value: "posted" };
  const days = await ledger.listEntries(booksId, {
    sourceKind: DAY_CLOSE_SOURCE,
  });
  if (!days.ok) return fail(days);
  if (days.value.entries.length > 0) return { ok: true, value: null };
  const rows = await ledger.listDrafts(booksId);
  if (!rows.ok) return fail(rows);
  if (
    rows.value.drafts.some(
      (each) =>
        each.source.kind === DAY_CLOSE_SOURCE &&
        each.source.id !== close.closeId,
    )
  )
    return { ok: true, value: null };
  const booksStart = `${input.firstMonth}-01`;
  const closes = await booksShopDayCloses.use()({
    env: scope.env,
    db: scope.db,
    organisationId: scope.organisationId,
    from: booksStart,
    to: close.businessDate,
  });
  if (!closes.ok) return { ok: false, error: closes.error };
  if (
    (closes.value ?? []).some(
      (each) =>
        each.closeId !== close.closeId && each.closedAt < close.closedAt,
    )
  )
    return { ok: true, value: null };
  const drawer = await ledger.accountLedger(
    booksId,
    "cash",
    close.businessDate.slice(0, 7),
    "drawer",
  );
  if (!drawer.ok) return fail(drawer);
  // The opening entry is dated the first day of the books, which can be the
  // day of the close: the balance takes each line up to the day's end.
  const before = drawer.value.rows.filter(
    (each) => each.bookDate <= close.businessDate,
  );
  return {
    ok: true,
    value: before.at(-1)?.balance ?? drawer.value.opening,
  };
}

const DRAFT_OUTCOMES = {
  waiting: "waiting",
  posted: "posted",
  dismissed: "skipped",
} as const satisfies Readonly<Record<LedgerDraft["state"], DayCloseOutcome>>;

/** A line of the day; an account of null is for the person to choose. */
type DayLine = Readonly<{
  accountCode: string | null;
  subAccountCode?: string;
  side: "debit" | "credit";
  amount: number;
  taxCategory?: string;
  taxAmount?: number;
  memo: string;
}>;

/** Where the money of a line is: an account and its sub-account. */
type Place = Pick<DayLine, "accountCode" | "subAccountCode">;

/**
 * The lines of a closed day, the checks that keep it from posting by
 * itself, and the sub-accounts that its lines need.
 */
function closedDayEntry(
  close: CommerceShopDayCloseV1,
  books: SetUpState,
  drawerBefore: number | null,
): Readonly<{
  lines: readonly DayLine[];
  checks: ReadonlySet<BooksDayCloseCheck>;
  subAccounts: readonly Readonly<{ accountCode: string; sub: SubAccount }>[];
}> {
  const { summary } = close;
  const lines: DayLine[] = [];
  const checks = new Set<BooksDayCloseCheck>();
  const subAccounts = new Map<
    string,
    Readonly<{ accountCode: string; sub: SubAccount }>
  >();
  const line = (entry: DayLine) => {
    if (entry.amount > 0) lines.push(entry);
  };
  const sub = (accountCode: string, wanted: SubAccount): string => {
    const account = books.accounts.find((each) => each.code === accountCode);
    if (!account?.subAccounts.some((each) => each.code === wanted.code))
      subAccounts.set(`${accountCode}/${wanted.code}`, {
        accountCode,
        sub: wanted,
      });
    return wanted.code;
  };
  const tenderLine = (
    tender: Readonly<{
      tender: CommerceShopDayTender;
      provider: string | null;
    }>,
  ): Place => {
    switch (tender.tender) {
      case "cash":
        return { accountCode: "cash", subAccountCode: "drawer" };
      case "stored_value":
        return { accountCode: "advances_received" };
      case "bank_transfer":
        return {
          accountCode: "accounts_receivable",
          subAccountCode: sub("accounts_receivable", BANK_TRANSFER),
        };
      case "provider":
        return {
          accountCode: "accounts_receivable",
          subAccountCode: sub(
            "accounts_receivable",
            providerSubAccount(tender.provider ?? "provider"),
          ),
        };
    }
  };
  const channelSub = (channel: string): string =>
    sub("sales", CHANNELS[channel as keyof typeof CHANNELS]);
  // The 売掛金 of a provider, or a line for the person when it is not known.
  const receivable = (provider: string | null): Place => {
    if (provider !== null) return tenderLine({ tender: "provider", provider });
    checks.add("payment_kind");
    return { accountCode: null };
  };
  // A move of money: a debit of one place and a credit of the other. A
  // signed amount below zero moves the other way.
  const move = (to: Place, from: Place, signed: number, memo: string) => {
    line({
      ...(signed < 0 ? from : to),
      side: "debit",
      amount: Math.abs(signed),
      memo,
    });
    line({
      ...(signed < 0 ? to : from),
      side: "credit",
      amount: Math.abs(signed),
      memo,
    });
  };

  if (summary.currency !== books.books.currency) checks.add("currency");
  for (const exception of summary.exceptions)
    checks.add(EXCEPTION_CHECKS[exception.code]);

  for (const tender of summary.tenders)
    line({
      ...tenderLine(tender),
      side: "debit",
      amount: tender.amount.amountMinor,
      memo: TENDER_MEMOS[tender.tender],
    });
  for (const sale of summary.sales) {
    const category = sale.export
      ? "sales_export"
      : SALES_CATEGORIES[sale.ratePercent];
    if (category === null) checks.add("rate");
    line({
      ...(category === null
        ? { accountCode: null }
        : {
            accountCode: "sales",
            subAccountCode: channelSub(sale.channel),
            taxCategory: category,
            taxAmount: sale.tax.amountMinor,
          }),
      side: "credit",
      amount: sale.amount.amountMinor,
      memo: sale.export
        ? `${CHANNEL_MEMOS[sale.channel]}売上 輸出免税`
        : `${CHANNEL_MEMOS[sale.channel]}売上 ${sale.ratePercent}%`,
    });
  }
  for (const charge of summary.charges) {
    // The shipping of an export is part of the export sale (輸出免税).
    const known =
      charge.kind === "shipping" && charge.export
        ? EXPORT_SHIPPING
        : CHARGES[charge.kind];
    if (known === null) checks.add("charge");
    line({
      ...(known === null
        ? { accountCode: null }
        : {
            accountCode: known.accountCode,
            taxCategory: known.taxCategory,
            ...(known.accountCode === "sales"
              ? { subAccountCode: sub("sales", CHANNELS.shipping) }
              : {}),
            // Shipping keeps the tax that the engine gives it. A tax quote
            // can give the shipping's tax to the lines; the shipping then
            // has none of its own, so the day's tax is still the receipts'.
            ...(known.taxCategory === "sales_10"
              ? { taxAmount: charge.tax.amountMinor }
              : {}),
          }),
      side: "credit",
      amount: charge.amount.amountMinor,
      memo: CHARGE_MEMOS[charge.kind],
    });
  }
  const held = { accountCode: "other_receivables" };
  const deposits = { accountCode: "deposits_received" };
  const otherCurrency = (amount: Readonly<{ currency: string }>) => {
    if (amount.currency !== books.books.currency) checks.add("currency");
  };
  for (const dispute of summary.disputes) {
    otherCurrency(dispute.amount);
    const amount = dispute.amount.amountMinor;
    switch (dispute.change) {
      // The provider holds the money until the card network decides.
      case "opened":
        move(held, receivable(dispute.provider), amount, "チャージバック");
        break;
      case "won":
        move(receivable(dispute.provider), held, amount, "チャージバック 勝ち");
        break;
      // The accountant chooses the account of the loss.
      case "lost":
        checks.add("dispute_lost");
        move({ accountCode: null }, held, amount, "チャージバック 負け");
        break;
    }
  }
  for (const capture of summary.unplacedCaptures) {
    otherCurrency(capture.amount);
    const amount = capture.amount.amountMinor;
    switch (capture.change) {
      // The provider took money that no order holds: the shop owes it.
      case "opened":
        move(receivable(capture.provider), deposits, amount, "注文のない入金");
        break;
      case "refunded":
        move(
          deposits,
          receivable(capture.provider),
          amount,
          "注文のない入金の返金",
        );
        break;
      // Its order was made by hand: the person places the money.
      case "placed_by_hand":
        checks.add("capture_placed");
        move(
          deposits,
          { accountCode: null },
          amount,
          "注文のない入金を手で注文に",
        );
        break;
    }
  }
  for (const refund of summary.refunds) {
    const category =
      refund.ratePercent === null
        ? null
        : RETURN_CATEGORIES[refund.ratePercent];
    if (category === null)
      checks.add(refund.ratePercent === null ? "refund_rate" : "rate");
    line({
      ...(category === null
        ? { accountCode: null }
        : {
            accountCode: "sales",
            subAccountCode: channelSub(refund.channel),
            taxCategory: category,
            // The refund takes back the tax of its receipt (積上げ).
            taxAmount: refund.tax.amountMinor,
          }),
      side: "debit",
      amount: refund.amount.amountMinor,
      memo: "返金",
    });
    line({
      ...tenderLine(refund),
      side: "credit",
      amount: refund.amount.amountMinor,
      memo: "返金",
    });
  }

  const drawer = { accountCode: "cash", subAccountCode: "drawer" };
  const safe = { accountCode: "cash", subAccountCode: "safe" };
  const overShort = { accountCode: "cash_over_short" };
  const difference = close.difference.amountMinor;
  move(drawer, overShort, difference, difference < 0 ? "現金不足" : "現金過剰");
  move(
    { accountCode: "suspense_payments" },
    drawer,
    close.cashPaidOut.amountMinor,
    "レジからの支払い",
  );
  // The counted cash less the next float goes to the safe; a float above
  // the count comes from the safe.
  const toSafe = close.countedCash.amountMinor - close.nextFloat.amountMinor;
  move(safe, drawer, toSafe, toSafe < 0 ? "金庫からレジへ" : "レジから金庫へ");
  // The first day in the books: the drawer of the books must hold the float
  // that the drawer started with.
  const gap =
    drawerBefore === null ? 0 : close.openingFloat.amountMinor - drawerBefore;
  if (gap !== 0) {
    checks.add("opening_float");
    move(drawer, { accountCode: null }, gap, "開始時の釣銭");
  }

  const sideTotal = (side: DayLine["side"]) =>
    lines
      .filter((each) => each.side === side)
      .reduce((sum, each) => sum + each.amount, 0);
  if (sideTotal("debit") !== sideTotal("credit")) checks.add("balance");
  return { lines, checks, subAccounts: [...subAccounts.values()] };
}

/** The checks of the exceptions that the engine leaves out of the sums. */
const EXCEPTION_CHECKS: Readonly<
  Record<
    CommerceShopDayCloseV1["summary"]["exceptions"][number]["code"],
    BooksDayCloseCheck
  >
> = {
  capture_time_unknown: "capture_time",
  payment_kind_unknown: "payment_kind",
  order_paid_across_days: "paid_across_days",
  order_totals_unmatched: "order_totals",
  rate_unknown: "rate",
  refund_rate_unknown: "refund_rate",
  currency_mismatch: "currency",
};

/** The sales category of a rate; null for a rate that Books does not post. */
const SALES_CATEGORIES: Readonly<
  Record<CommerceShopDayRatePercent, string | null>
> = { 0: null, 8: "sales_8_reduced", 10: "sales_10" };

const RETURN_CATEGORIES: Readonly<
  Record<CommerceShopDayRatePercent, string | null>
> = { 0: null, 8: "sales_return_8_reduced", 10: "sales_return_10" };

/**
 * The charges of an order that Books posts: shipping is a sale at 10%, and
 * duty that the shop collected and the foreign tax of an export are
 * deposits (預り金). A service fee, a tip and a rounding wait for a person,
 * who chooses the account.
 */
const CHARGES: Readonly<
  Record<
    CommerceShopDayCloseV1["summary"]["charges"][number]["kind"],
    Readonly<{ accountCode: string; taxCategory: string }> | null
  >
> = {
  shipping: { accountCode: "sales", taxCategory: "sales_10" },
  duty: { accountCode: "deposits_received", taxCategory: "outside_scope" },
  foreign_tax: {
    accountCode: "deposits_received",
    taxCategory: "outside_scope",
  },
  service_fee: null,
  tip: null,
  rounding: null,
};

/** The shipping of an export: 売上高 (送料) at 輸出免税. */
const EXPORT_SHIPPING = { accountCode: "sales", taxCategory: "sales_export" };

const CHARGE_MEMOS = {
  shipping: "送料",
  duty: "関税",
  foreign_tax: "外国の税",
  service_fee: "サービス料",
  tip: "チップ",
  rounding: "端数調整",
} as const;

const TENDER_MEMOS = {
  cash: "現金売上",
  bank_transfer: "銀行振込の売上",
  stored_value: "ギフトカード・クレジットの利用",
  provider: "決済サービスの売上",
} as const;

const CHANNEL_MEMOS = {
  counter: "店頭",
  online: "通販",
  marketplace: "モール",
  agent: "エージェント",
} as const;

/** The sub-account of 売上高 for each channel; the chart has the first three. */
const CHANNELS = {
  counter: {
    code: "counter",
    nameJa: "店頭",
    nameEn: "Counter",
    role: "channel",
  },
  online: { code: "online", nameJa: "通販", nameEn: "Online", role: "channel" },
  shipping: {
    code: "shipping",
    nameJa: "送料",
    nameEn: "Shipping",
    role: "channel",
    defaultTaxCategory: "sales_10",
  },
  marketplace: {
    code: "marketplace",
    nameJa: "モール",
    nameEn: "Marketplace",
    role: "channel",
  },
  agent: {
    code: "agent",
    nameJa: "エージェント",
    nameEn: "Agent",
    role: "channel",
  },
} as const satisfies Readonly<Record<string, SubAccount>>;

const BANK_TRANSFER: SubAccount = {
  code: "bank_transfer",
  nameJa: "銀行振込",
  nameEn: "Bank transfer",
  role: "other",
};
