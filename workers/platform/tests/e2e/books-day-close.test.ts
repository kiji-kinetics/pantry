// Plan 110 phase 2: the books post a day that the shop closed. A café sells
// two cookies and a milk tea for cash at the Register and gives one cookie
// back in cash. The barista closes the shop's first day on the Close the day
// sheet: a viewer gets no day and closes nothing, and a cash sale after the
// barista's read refuses the close, so the barista counts again. The drawer
// started with a float of ¥1,000, which the opening entry of the books holds
// in 現金 (レジ) beside ¥50,000 in 現金 (金庫); ¥500 went on milk, and the
// count is ¥100 less than the drawer should hold. A repeat of the request answers the same
// close, and a second close of the day is refused. The feed drain puts the
// close on the event queue, and the queue consumer posts one entry with the
// close as its source. While the ledger engine does not answer, the day
// waits for a retry and nothing is posted. The entry keeps the tax of each
// receipt (積上げ), and the drawer holds the next float in the books. A second
// delivery posts nothing more. A second shop charges no consumption tax at
// its counter, and its drawer started with a float of ¥500 that its books do
// not hold. Books does not post a sale at 0%, and the first day in the books
// must start from their 現金 (レジ): the day waits as a row with both
// reasons and a line of the float. The owner confirms it with the accounts
// they choose, the float from the bank, and the books' drawer then holds the
// next float. A third shop closes today but starts its books next month: the
// day is before the books, so its delivery is done with nothing to post and
// is not retried. The artifact is `output/plan-110/books-day-close.json`.
//
// The second journey closes a day through the chat agent, with the operation
// `shop_day.close` (FND-12). The owner asks: the agent reads the day and asks
// for its close with the owner's count, and nothing closes: a card waits for
// the owner. A viewer and the barista cannot answer that card, and the owner
// says no. The barista's own card waits while a customer pays in cash, so its
// allow closes nothing and the day stays open; the barista's fresh card
// closes the day, and the books post it. A close of a closed day is refused,
// and no card waits. The model answers from a script and only chooses the
// tool call; product code reads the day, makes the card and closes the day.
// The artifact is `output/plan-110/books-day-close-agent.json`.
//
// The third journey (slice 5) is the café of the KOMOJU journeys. Buyers pay
// three konbini orders. The first buyer's chargeback opens, the second
// buyer's opens and the café wins it, and the third buyer's opens. Two
// buyers pay vouchers whose checkout had ended, so no order holds the money;
// staff refund the first. The day posts one balanced entry by itself: the
// money of each open chargeback waits in 未収入金, the money with no order
// in 預り金, and 売掛金 of KOMOJU moves with each. The next day the café
// loses the third chargeback and staff make the second payment's order by
// hand: the day waits with both checks, and the owner confirms it with the
// accounts they choose. KOMOJU then pays the first day into the bank in two
// parts: each line of the bank file waits for KOMOJU's fee. The admin enters
// the first fee while the ledger engine refuses each clearing link: the
// payout posts and its line matches, but the day stays open. A second "Post
// the payouts" adds the missing links (a third adds nothing), and the admin
// confirms the second line's row in the journal, not on the fee route: the
// rest of 売掛金 of KOMOJU of that day clears (no open line stays). A shop closes one
// day for each local date, so the shop moves its zone from Pago Pago (UTC−11)
// to Kiritimati (UTC+14) between the two closes. The KOMOJU webhook of a chargeback ends in the engine's
// dispute command, which the journey sends with the operator token. An
// export order is proven in the engine journey only: no Platform kit has a
// shipping storefront. The artifact is
// `output/plan-110/books-day-close-payments.json`.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import type { CommerceShopDayCloseV1 } from "@kiji-kinetics/commerce-client";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  booksReason,
  type BooksMonthView,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import { refundCounterSale } from "@kiji-kinetics/area-cafe/ui/features/terminals/counter-sale-api";
import {
  createBooksDayCloseQueueMessage,
  type BooksDayCloseQueueMessage,
} from "@kiji-kinetics/area-books-contract/server/day-close-queue";
import { receiveClosedDay } from "@kiji-kinetics/area-books/server/day-close";
import { postProviderFee } from "@kiji-kinetics/area-books/server/statements";
import { parseOrganisationId, parseRequestId } from "@kiji-kinetics/kernel/ids";
import {
  ledgerLocalDate,
  ledgerNextMonth,
  parseLedgerOpenItemList,
} from "@kiji-kinetics/ledger-contracts";
import type { LedgerEntry } from "@kiji-kinetics/ledger-contracts";

import { parseShopDayView } from "@kiji-kinetics/kitchen-control-api";

import { writeArtifact } from "./bake-support";
import {
  books,
  month,
  postPayouts,
  setUpBooks,
  statement,
  toolValue,
  uploadStatement,
  utf8Csv,
} from "./books-support";
import { required } from "./cafe-order-support";
import { drainCommerceFeed } from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import {
  COOKIE_ENTRY,
  DRINK_ENTRY,
  openRegisterCounter,
  portalCounterTransports,
  publishCashCounter,
  registerObservation,
  sellForCash,
  setupRegisterShop,
} from "./counter-register-support";
import {
  latePaidVoucher,
  openKomojuShop,
  payKonbini as payKonbiniOrder,
  paymentOf,
  type Voucher,
} from "./komoju-shop-support";
import { installMemoryFixture, joinMember, workKind } from "./memory-support";
import {
  agentKnowsTheEnd,
  decideOperation,
  waitingOperations,
} from "./operation-support";
import { MERCHANT } from "./pi-sdk-effect-support";
import { organisationDatabase } from "./organisation-database";
import { ORGANISATION_ID } from "./slack-journey-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";

const OPEN = { closed: false, opensAtMinute: 0, closesAtMinute: 1440 };
const HOURS = {
  timeZone: "Asia/Tokyo",
  week: [OPEN, OPEN, OPEN, OPEN, OPEN, OPEN, OPEN],
  specialDays: [],
};
const jpy = (amountMinor: number) => ({ amountMinor, currency: "JPY" });

/**
 * The opening entry of a shop whose drawer starts with a float of ¥1,000:
 * the float in 現金 (レジ), ¥50,000 in the safe and the rest in the bank.
 * The first closed day posts by itself only from the float in the drawer.
 */
const FLOAT_IN_THE_DRAWER: Parameters<typeof setUpBooks>[2] = [
  {
    accountCode: "cash",
    subAccountCode: "drawer",
    side: "debit",
    amount: 1_000,
  },
  {
    accountCode: "cash",
    subAccountCode: "safe",
    side: "debit",
    amount: 50_000,
  },
  { accountCode: "ordinary_deposits", side: "debit", amount: 949_000 },
  { accountCode: "capital_stock", side: "credit", amount: 1_000_000 },
];

type Shop = Awaited<ReturnType<typeof setupRegisterShop>>;
/** A shop with books, and its owner, as the Books routes need them. */
type BooksShop = Readonly<{
  organisationId: Shop["organisationId"];
  owner: Readonly<{ session: IssuedControlSession }>;
}>;

it(
  "posts a closed day from the feed through the queue of Books, retries while the ledger engine is away, and makes a row that waits for a sale at 0%",
  { timeout: 300_000 },
  async (): Promise<void> => {
    // 1. The café opens its books and its hours, and sells for cash.
    const shop = await setupRegisterShop("dayclose");
    const admin = adminClient();
    await required(admin.setShopHours(shop.merchantId, { hours: HOURS }));
    await setUpBooks(shop, undefined, FLOAT_IN_THE_DRAWER);
    const staff = shop.staff;
    const cookie = await sellForCash(
      staff.session,
      shop.organisationId,
      shop.locationId,
      [COOKIE_ENTRY],
    );
    await sellForCash(staff.session, shop.organisationId, shop.locationId, [
      COOKIE_ENTRY,
      DRINK_ENTRY,
    ]);
    // The tax of the cookie's receipt, as the engine keeps the order.
    const cookieTax = (
      await required(
        admin.readOrderRecord(
          shop.merchantId,
          cookie.afterSale?.order.id ?? "",
        ),
      )
    ).order.totals.tax.amountMinor;
    // The owner gives the first cookie back in cash at the Register.
    const refunded = await refundCounterSale(
      shop.organisationId,
      cookie.checkoutId,
      portalCounterTransports(shop.owner.session).mutate,
    );
    expect(refunded.afterSale?.refundState).toBe("completed");

    // 2. The Close the day sheet. A viewer gets no day and closes nothing.
    const viewerRead = await sheet(shop, shop.viewer, "GET");
    expect(viewerRead.status).toBe(403);
    expect(viewerRead.body).toMatchObject({ error: "bake_role_insufficient" });
    const viewerClose = await sheet(shop, shop.viewer, "POST", {
      businessDate: "2027-01-01",
      countedCashMinor: 0,
      cashPaidOutMinor: 0,
      nextFloatMinor: 0,
      openingFloatMinor: 0,
      expectedBeforePaidOutMinor: 0,
    });
    expect(viewerClose.status).toBe(404);
    expect(viewerClose.body).toMatchObject({
      error: "organisation_role_insufficient",
    });

    // The barista reads the shop's first day, then a customer pays a milk
    // tea in cash: the expected cash that the barista saw no longer holds,
    // so the close is refused and nothing closes.
    const seen = await openDay(shop);
    expect(seen.firstClose).toBe(true);
    expect(seen.summary.cash.openingFloat).toEqual(jpy(0));
    await sellForCash(staff.session, shop.organisationId, shop.locationId, [
      DRINK_ENTRY,
    ]);
    const stale = await sheet(shop, staff, "POST", {
      businessDate: seen.summary.businessDate,
      countedCashMinor: seen.expectedBeforePaidOutMinor,
      cashPaidOutMinor: 0,
      nextFloatMinor: 0,
      openingFloatMinor: 0,
      expectedBeforePaidOutMinor: seen.expectedBeforePaidOutMinor,
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ error: "shop_day_changed" });

    // The day as the sheet shows it after the barista looks again.
    const open = await openDay(shop);
    expect(open.firstClose).toBe(true);
    const { summary } = open;
    const cashSales = summary.cash.sales.amountMinor;
    const cashRefunds = summary.cash.refunds.amountMinor;
    expect(open.expectedBeforePaidOutMinor).toBe(cashSales - cashRefunds);
    expect(cashSales).toBeGreaterThan(seen.summary.cash.sales.amountMinor);
    const counterSales = summary.sales.find(
      (each) => each.channel === "counter" && each.ratePercent === 10,
    );
    if (counterSales === undefined) throw new Error("No counter sales at 10%");
    expect(summary.exceptions).toEqual([]);
    expect(cashRefunds).toBe(cookie.quote?.amount.amountMinor);

    // 3. The barista closes the day: the drawer started with a float of
    //    ¥1,000, ¥500 went on milk, the count is ¥100 short, and ¥300 stays
    //    as the float for tomorrow; the rest goes to the safe.
    const openingFloat = 1_000;
    const expected = openingFloat + cashSales - cashRefunds - 500;
    const counted = expected - 100;
    const cash = {
      businessDate: open.summary.businessDate,
      countedCashMinor: counted,
      cashPaidOutMinor: 500,
      nextFloatMinor: 300,
      openingFloatMinor: openingFloat,
      expectedBeforePaidOutMinor: open.expectedBeforePaidOutMinor,
    };
    const closeKey = `close_${shop.merchantId}`;
    const closed = await sheet(shop, staff, "POST", cash, closeKey);
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    expect(closed.body).toMatchObject({
      outcome: {
        businessDate: open.summary.businessDate,
        expectedCashMinor: expected,
        countedCashMinor: counted,
        differenceMinor: -100,
        currency: "JPY",
      },
    });
    const close = closedDay((await sheet(shop, staff, "GET")).body);
    expect(close.openingFloat).toEqual(jpy(openingFloat));
    expect(close.summary.cash.openingFloat).toEqual(jpy(openingFloat));
    expect(close.expectedCash).toEqual(jpy(expected));
    expect(close.difference.amountMinor).toBe(-100);
    // The same request again answers the same close; the sheet reads the
    // day as closed; a second close of the day is refused.
    const repeat = await sheet(shop, staff, "POST", cash, closeKey);
    expect(repeat).toEqual(closed);
    const after = await sheet(shop, staff, "GET");
    expect(parseShopDayView(after.body)).toEqual({ state: "closed", close });
    const second = await sheet(shop, staff, "POST", {
      ...cash,
      openingFloatMinor: null,
    });
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ error: "day_already_closed" });
    const message = dayCloseMessage(shop.organisationId, close.closeId);

    // 4. The ledger engine does not answer: the day waits for a retry, and
    //    the books have no entry of it.
    const away = await receiveClosedDay({ env: ledgerAway(), message });
    expect(away).toEqual({ kind: "retry", code: "books_unavailable" });
    const businessMonth = close.businessDate.slice(0, 7);
    expect(
      dayEntries(await month(shop, shop.owner, businessMonth), close),
    ).toHaveLength(0);

    // 5. The feed drain puts the close on the queue; the consumer posts it.
    //    The books hold the day's opening float in 現金 (レジ), so the first
    //    day posts by itself; the ¥50,000 in 現金 (金庫) is not the drawer.
    const drained = await drainCommerceFeed(shop.organisationId);
    expect(drained.kind).toBe("drained");
    const entry = await postedDay(shop, close);
    expect(entry.actor).toEqual({ kind: "app", id: "books.day_close" });
    expect(entry.bookDate).toBe(close.businessDate);
    const line = (
      accountCode: string,
      side: "debit" | "credit",
      subAccountCode: string | null = null,
    ) => lineSum(entry, accountCode, side, subAccountCode);
    // The sales at 10% keep the tax of each receipt that the engine gave.
    const sales = entry.lines.find(
      (each) => each.accountCode === "sales" && each.side === "credit",
    );
    expect(sales).toMatchObject({
      subAccountCode: "counter",
      amount: counterSales.amount.amountMinor,
      taxCategory: "sales_10",
      taxAmount: counterSales.tax.amountMinor,
    });
    // With these prices the sum of the receipts' tax is not the tax of the
    // day's total rounded down: the books keep the receipts' sum.
    expect(counterSales.tax.amountMinor).not.toBe(
      Math.floor((counterSales.amount.amountMinor * 10) / 110),
    );
    // The refund takes back the tax that the cookie's receipt charged.
    const refund = summary.refunds[0];
    expect(refund?.tax.amountMinor).toBe(cookieTax);
    expect(
      entry.lines.find(
        (each) => each.accountCode === "sales" && each.side === "debit",
      ),
    ).toMatchObject({
      taxCategory: "sales_return_10",
      amount: cashRefunds,
      taxAmount: cookieTax,
    });
    expect(line("cash", "debit", "drawer")).toBe(cashSales);
    expect(line("cash_over_short", "debit")).toBe(100);
    expect(line("suspense_payments", "debit")).toBe(500);
    expect(line("cash", "debit", "safe")).toBe(
      counted - close.nextFloat.amountMinor,
    );
    // The drawer goes from the float that it started with to the next
    // float, in the books as in the shop.
    expect(
      line("cash", "debit", "drawer") - line("cash", "credit", "drawer"),
    ).toBe(close.nextFloat.amountMinor - openingFloat);

    // 6. A second delivery of the same close posts nothing more.
    const again = await receiveClosedDay({ env, message });
    expect(again).toEqual({ kind: "done", outcome: "posted" });
    expect(
      dayEntries(await month(shop, shop.owner, businessMonth), close),
    ).toHaveLength(1);

    // 7. A second shop charges no consumption tax at its counter, and its
    //    drawer started with a float of ¥500 that its books do not hold.
    //    Books does not post a sale at 0%, and the first day in the books
    //    starts from their 現金 (レジ): the day waits with both reasons.
    const exempt = await setupRegisterShop("dayclose-exempt");
    await required(admin.setShopHours(exempt.merchantId, { hours: HOURS }));
    await setUpBooks(exempt);
    await noTaxCounter(admin, exempt);
    const plain = await sellForCash(
      exempt.staff.session,
      exempt.organisationId,
      exempt.locationId,
      [COOKIE_ENTRY],
    );
    const plainAmount = plain.quote?.amount.amountMinor ?? 0;
    // The whole count stays in the drawer as the next float.
    const exemptFloat = 500;
    const exemptClose = await closeDay(admin, exempt, {
      openingFloat: exemptFloat,
      countedCash: exemptFloat + plainAmount,
      cashPaidOut: 0,
      nextFloat: exemptFloat + plainAmount,
    });
    expect(exemptClose.difference.amountMinor).toBe(0);
    expect(exemptClose.summary.sales).toEqual([
      {
        channel: "counter",
        ratePercent: 0,
        export: false,
        amount: jpy(plainAmount),
        tax: jpy(0),
      },
    ]);
    await drainCommerceFeed(exempt.organisationId);
    const waiting = await waitingDay(exempt, exemptClose);
    expect(waiting.reason).toBe(
      booksReason("day_close", ["rate", "opening_float"]),
    );
    expect(waiting.lines).toEqual([
      expect.objectContaining({
        accountCode: "cash",
        subAccountCode: "drawer",
        side: "debit",
        amount: plainAmount,
      }),
      expect.objectContaining({
        accountCode: null,
        side: "credit",
        amount: plainAmount,
        taxAmount: null,
      }),
      expect.objectContaining({
        accountCode: "cash",
        subAccountCode: "drawer",
        side: "debit",
        amount: exemptFloat,
        memo: "開始時の釣銭",
      }),
      expect.objectContaining({
        accountCode: null,
        side: "credit",
        amount: exemptFloat,
        memo: "開始時の釣銭",
      }),
    ]);
    // The owner books the sale as sales outside the tax and the float as
    // money from the bank, and confirms.
    const confirmed = await books(
      exempt,
      exempt.owner,
      "POST",
      `/drafts/${waiting.draftId}/confirm`,
      {
        version: waiting.version,
        bookDate: waiting.bookDate,
        memo: waiting.memo,
        lines: [
          {
            accountCode: "cash",
            subAccountCode: "drawer",
            side: "debit",
            amount: plainAmount,
          },
          {
            accountCode: "sales",
            subAccountCode: "counter",
            side: "credit",
            amount: plainAmount,
            taxCategory: "outside_scope",
          },
          {
            accountCode: "cash",
            subAccountCode: "drawer",
            side: "debit",
            amount: exemptFloat,
            memo: "開始時の釣銭",
          },
          {
            accountCode: "ordinary_deposits",
            side: "credit",
            amount: exemptFloat,
            memo: "開始時の釣銭",
          },
        ],
      },
    );
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    const exemptMonth = await month(
      exempt,
      exempt.owner,
      exemptClose.businessDate.slice(0, 7),
    );
    expect(exemptMonth.drafts).toHaveLength(0);
    const exemptEntries = dayEntries(exemptMonth, exemptClose);
    expect(exemptEntries).toHaveLength(1);
    // The books' drawer started at nothing and now holds the next float.
    const exemptEntry = exemptEntries[0]!;
    expect(
      lineSum(exemptEntry, "cash", "debit", "drawer") -
        lineSum(exemptEntry, "cash", "credit", "drawer"),
    ).toBe(exemptClose.nextFloat.amountMinor);
    // A later delivery of the confirmed day posts nothing more.
    expect(
      await receiveClosedDay({
        env,
        message: dayCloseMessage(exempt.organisationId, exemptClose.closeId),
      }),
    ).toEqual({ kind: "done", outcome: "posted" });

    // 8. A third shop closes today, but its books start next month. The
    //    day is before the books: its delivery is done with nothing to
    //    post, so the queue does not retry it into the dead letters, and no
    //    row waits.
    const early = await setupRegisterShop("dayclose-early");
    await required(admin.setShopHours(early.merchantId, { hours: HOURS }));
    const earlyClose = await closeDay(admin, early, {
      openingFloat: 0,
      countedCash: 0,
      cashPaidOut: 0,
      nextFloat: 0,
    });
    const booksMonth = ledgerNextMonth(earlyClose.businessDate.slice(0, 7));
    await setUpBooks(early, booksMonth);
    const beforeBooks = await receiveClosedDay({
      env,
      message: dayCloseMessage(early.organisationId, earlyClose.closeId),
    });
    expect(beforeBooks).toEqual({ kind: "done", outcome: "skipped" });
    expect((await month(early, early.owner, booksMonth)).drafts).toEqual([]);

    await writeArtifact("plan-110/books-day-close.json", {
      journey: "books-day-close",
      day: {
        businessDate: close.businessDate,
        window: close.window,
        sales: summary.sales,
        refunds: summary.refunds,
        cash: {
          openingFloat,
          expected: close.expectedCash.amountMinor,
          counted,
          difference: close.difference.amountMinor,
          paidOut: 500,
          nextFloat: close.nextFloat.amountMinor,
        },
      },
      sheet: {
        viewer: { read: viewerRead.status, close: viewerClose.status },
        staleClose: stale.body,
        repeat: repeat.status,
        afterClose: parseShopDayView(after.body).state,
        secondClose: second.body,
      },
      ledgerAway: away,
      entry: {
        source: entry.source,
        lines: entry.lines.map((each) => ({
          account: each.accountCode,
          sub: each.subAccountCode,
          side: each.side,
          amount: each.amount,
          taxCategory: each.taxCategory,
          taxAmount: each.taxAmount,
          memo: each.memo,
        })),
      },
      exemptDay: {
        sales: exemptClose.summary.sales,
        openingFloat: exemptClose.openingFloat.amountMinor,
        nextFloat: exemptClose.nextFloat.amountMinor,
        waitingReason: waiting.reason,
        waitingLines: waiting.lines.map((each) => ({
          account: each.accountCode,
          sub: each.subAccountCode,
          side: each.side,
          amount: each.amount,
          memo: each.memo,
        })),
        confirmed: confirmed.status,
      },
      dayBeforeBooks: {
        businessDate: earlyClose.businessDate,
        firstMonth: booksMonth,
        delivery: beforeBooks,
      },
    });
  },
);

it(
  "the chat agent reads the day and asks for its close on a card: only the person who asked answers it, a sale since the card stops it, and a fresh card closes the day that the books post",
  { timeout: 300_000 },
  async (): Promise<void> => {
    // 1. A café with its books and its hours sells a cookie for cash.
    const fixture = await installMemoryFixture();
    const { organisationId, author: owner, viewer } = fixture;
    const barista = await joinMember(
      organisationId,
      "dayagent-barista",
      "operator",
    );
    const { merchantId, locationId } = await openRegisterCounter(
      "dayagent",
      organisationId,
      owner.userId,
    );
    await required(adminClient().setShopHours(merchantId, { hours: HOURS }));
    const shop = {
      organisationId,
      base: controlBase(organisationId),
      owner,
      staff: barista,
    };
    await setUpBooks(shop, undefined, FLOAT_IN_THE_DRAWER);
    await sellForCash(barista.session, organisationId, locationId, [
      COOKIE_ENTRY,
    ]);

    // 2. The owner asks. The agent reads the day as the sheet shows it.
    //    The access defaults of a shop hold the read and the close of the
    //    day, so no script asks for a permission: a turn without the tool
    //    fails here.
    const read = installScriptedModel({
      READDAY: {
        tool: "shop_day_read",
        args: {},
        ask: [],
      },
    });
    await scriptedChat(fixture, owner, "READDAY");
    const agentDay = toolValue<Awaited<ReturnType<typeof openDay>>>(
      lastScriptedOutput(read, "READDAY"),
    );
    const seen = await openDay(shop);
    // The same day as the sheet; the window ends at each read.
    expect(agentDay).toMatchObject({
      state: "open",
      expectedBeforePaidOutMinor: seen.expectedBeforePaidOutMinor,
      firstClose: seen.firstClose,
      summary: {
        businessDate: seen.summary.businessDate,
        sales: seen.summary.sales,
        tenders: seen.summary.tenders,
        cash: seen.summary.cash,
      },
    });
    expect(agentDay.firstClose).toBe(true);

    // The agent asks for the close with the owner's count: a float of
    // ¥1,000, ¥500 paid out for milk, ¥300 for tomorrow, and ¥630 over. It
    // gives the date and the expected cash of the day that it read.
    const openingFloat = 1_000;
    const paidOut = 500;
    const expectedSeen =
      openingFloat + agentDay.expectedBeforePaidOutMinor - paidOut;
    const count = (
      counted: number,
      day: Pick<
        typeof agentDay,
        "summary" | "expectedBeforePaidOutMinor"
      > = agentDay,
    ) => ({
      businessDate: day.summary.businessDate,
      expectedBeforePaidOutMinor: day.expectedBeforePaidOutMinor,
      countedCashMinor: counted,
      cashPaidOutMinor: paidOut,
      nextFloatMinor: 300,
      openingFloatMinor: openingFloat,
    });
    const proposals = installScriptedModel({
      CLOSEOWNER: {
        tool: "shop_day_close",
        args: count(expectedSeen + 630),
        ask: [],
      },
      CLOSESTALE: {
        tool: "shop_day_close",
        args: count(expectedSeen - 570),
        ask: [],
      },
    });
    const ownerChat = await scriptedChat(fixture, owner, "CLOSEOWNER");
    expect(lastScriptedOutput(proposals, "CLOSEOWNER")).toContain(
      "operation_staged",
    );
    const yen = (amount: number) => `¥${amount.toLocaleString("en")}`;
    const [ownerCard, ...otherCards] = await waitingOperations(shop, owner);
    if (ownerCard === undefined) throw new Error("No card waits for the owner");
    expect(otherCards).toEqual([]);
    expect(ownerCard).toMatchObject({
      operation: "shop_day.close",
      level: 2,
      title: { en: "Close the day", ja: "レジを締める" },
      facts: [
        { label: { en: "Day" }, after: agentDay.summary.businessDate },
        { label: { en: "Float at the start" }, after: yen(openingFloat) },
        { label: { en: "Counted cash" }, after: yen(expectedSeen + 630) },
        { label: { en: "Cash paid out" }, after: yen(paidOut) },
        { label: { en: "Float for tomorrow" }, after: yen(300) },
        { label: { en: "The drawer should hold" }, after: yen(expectedSeen) },
        { label: { en: "Difference" }, after: { en: "¥630 over" } },
      ],
    });
    expect((await openDay(shop)).state).toBe("open");

    // 3. The card is for the owner: a viewer and the barista cannot answer
    //    it. The owner says no, and the day stays open.
    const byViewer = await decideOperation(shop, viewer, ownerCard, "allow");
    expect(byViewer.status).toBe(404);
    expect(
      (await decideOperation(shop, barista, ownerCard, "allow")).status,
    ).toBe(404);
    const refusedCard = await decideOperation(shop, owner, ownerCard, "refuse");
    expect(refusedCard.status, JSON.stringify(refusedCard.body)).toBe(200);
    await agentKnowsTheEnd(owner, ownerChat);
    expect(await waitingOperations(shop, owner)).toEqual([]);
    expect((await openDay(shop)).state).toBe("open");

    // 4. The barista asks for a card with their count, then a customer
    //    pays a milk tea in cash. The expected cash of the card no longer
    //    holds: the allow closes nothing, and the day stays open.
    //    A barista chats from the Register page. The access defaults give
    //    the operators the close, as the Close the day sheet does.
    const register = registerObservation("Empty");
    const staleChat = await scriptedChat(
      fixture,
      barista,
      "CLOSESTALE",
      register,
    );
    const [staleCard] = await waitingOperations(shop, barista);
    if (staleCard === undefined) throw new Error("No card for the barista");
    expect(staleCard.facts.at(-1)).toMatchObject({
      after: { en: "¥570 short", ja: "¥570の不足" },
    });
    await sellForCash(barista.session, organisationId, locationId, [
      DRINK_ENTRY,
    ]);
    const stale = await decideOperation(shop, barista, staleCard, "allow");
    expect(stale.status).toBe(409);
    const staleBody = stale.body;
    expect(staleBody).toMatchObject({ error: "shop_day_changed" });
    // A chat of an operator gets no turn of its own after a card: the
    // Register page must be on the screen for each turn (PRT-01).
    expect(await workKind(barista, staleChat)).toBe("ready");
    expect(await waitingOperations(shop, barista)).toEqual([]);
    const after = await openDay(shop);
    expect(after.expectedBeforePaidOutMinor).toBeGreaterThan(
      agentDay.expectedBeforePaidOutMinor,
    );

    // 5. The barista counts again. The fresh card has the new figure, and
    //    its allow closes the day with the count that matches.
    const expectedNow =
      openingFloat + after.expectedBeforePaidOutMinor - paidOut;
    const fresh = installScriptedModel({
      CLOSEFRESH: {
        tool: "shop_day_close",
        args: count(expectedNow, after),
        ask: [],
      },
    });
    const freshChat = await scriptedChat(
      fixture,
      barista,
      "CLOSEFRESH",
      register,
    );
    expect(lastScriptedOutput(fresh, "CLOSEFRESH")).toContain(
      "operation_staged",
    );
    const [freshCard] = await waitingOperations(shop, barista);
    if (freshCard === undefined) throw new Error("No fresh card");
    expect(freshCard.facts.slice(-2)).toMatchObject([
      { after: yen(expectedNow) },
      { after: { en: "Matches" } },
    ]);
    const confirmed = await decideOperation(shop, barista, freshCard, "allow");
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    expect(confirmed.body).toMatchObject({
      outcome: {
        businessDate: after.summary.businessDate,
        expectedCashMinor: expectedNow,
        differenceMinor: 0,
      },
    });
    expect(await workKind(barista, freshChat)).toBe("ready");
    const closedRead = await sheet(shop, barista, "GET");
    const close = closedDay(closedRead.body);
    expect(close.openingFloat).toEqual(jpy(openingFloat));
    expect(close.cashPaidOut).toEqual(jpy(paidOut));
    expect(close.expectedCash).toEqual(jpy(expectedNow));
    expect(close.countedCash).toEqual(jpy(expectedNow));
    expect(close.difference.amountMinor).toBe(0);
    expect(close.nextFloat).toEqual(jpy(300));

    // 6. A close of the closed day is refused, and no card waits.
    const again = installScriptedModel({
      CLOSEAGAIN: {
        tool: "shop_day_close",
        args: count(expectedNow, after),
        ask: [],
      },
    });
    await scriptedChat(fixture, owner, "CLOSEAGAIN");
    const refusedAgain = lastScriptedOutput(again, "CLOSEAGAIN");
    expect(refusedAgain).toContain("The shop closed this day already.");
    expect(refusedAgain).not.toContain("operation_staged");
    expect(await waitingOperations(shop, owner)).toEqual([]);

    // 7. The feed drain puts the close on the queue; the books post it.
    expect((await drainCommerceFeed(organisationId)).kind).toBe("drained");
    const entry = await postedDay(shop, close);
    expect(entry.bookDate).toBe(close.businessDate);

    await writeArtifact("plan-110/books-day-close-agent.json", {
      journey: "books-day-close",
      agentRead: {
        businessDate: agentDay.summary.businessDate,
        expectedBeforePaidOutMinor: agentDay.expectedBeforePaidOutMinor,
        firstClose: agentDay.firstClose,
      },
      ownerCard: { title: ownerCard.title, facts: ownerCard.facts },
      viewerAllow: byViewer.status,
      ownerRefuse: refusedCard.status,
      staleCard: { facts: staleCard.facts, allow: staleBody },
      freshCard: { facts: freshCard.facts, allow: confirmed.body },
      close: {
        businessDate: close.businessDate,
        expected: close.expectedCash.amountMinor,
        counted: close.countedCash.amountMinor,
        difference: close.difference.amountMinor,
        nextFloat: close.nextFloat.amountMinor,
      },
      closedDayCard: refusedAgain.slice(0, 300),
      entry: { source: entry.source, bookDate: entry.bookDate },
    });
  },
);

it(
  "posts a day with chargebacks and money with no order, and makes a row that waits for a lost chargeback and an order made by hand",
  { timeout: 300_000 },
  async (): Promise<void> => {
    // 1. The café of the KOMOJU journeys opens its books. Its first day
    //    closes in Pago Pago, so the books start in that day's month.
    const { komoju, owner } = await openKomojuShop();
    const shop: BooksShop = {
      organisationId: ORGANISATION_ID,
      owner: { session: owner },
    };
    const admin = adminClient();
    const zone = async (timeZone: string) =>
      required(admin.setShopHours(MERCHANT, { hours: { ...HOURS, timeZone } }));
    await zone(FIRST_ZONE);
    await setUpBooks(
      shop,
      ledgerLocalDate(new Date().toISOString(), FIRST_ZONE).slice(0, 7),
    );

    // 2. Three konbini orders. The first chargeback opens; the second opens
    //    and the café wins it; the third opens. Two vouchers are paid after
    //    their checkout ended, and staff refund the first in KOMOJU.
    const open = await payKonbini(komoju, "dispute-open");
    const won = await payKonbini(komoju, "dispute-won");
    const lost = await payKonbini(komoju, "dispute-lost");
    const refunded = await latePaidVoucher(komoju, "capture-refunded");
    const byHand = await latePaidVoucher(komoju, "capture-by-hand");
    const start = Date.now() - 60_000;
    const at = (seconds: number) => new Date(start + seconds * 1_000);
    await chargeback(admin, open, "cb_open", { state: "open", at: at(1) });
    await chargeback(admin, won, "cb_won", { state: "open", at: at(2) });
    await chargeback(admin, won, "cb_won", { state: "won", at: at(3) });
    await chargeback(admin, lost, "cb_lost", { state: "open", at: at(4) });
    await resolveCapture(refunded, "refunded");
    const firstClose = await closeKomojuDay(admin, "close_komoju_first");
    const { summary } = firstClose;
    expect(summary.disputes.map((each) => each.change).sort()).toEqual([
      "opened",
      "opened",
      "opened",
      "won",
    ]);
    expect(summary.disputes.map((each) => each.provider)).toEqual(
      summary.disputes.map(() => "komoju_online"),
    );
    expect(summary.unplacedCaptures.map((each) => each.change).sort()).toEqual([
      "opened",
      "opened",
      "refunded",
    ]);

    // 3. The feed drain gives the day to Books, which posts one balanced
    //    entry by itself.
    await drainCommerceFeed(ORGANISATION_ID);
    const entry = await postedDay(shop, firstClose);
    const sum = (
      accountCode: string,
      side: "debit" | "credit",
      subAccountCode: string | null = null,
    ) => lineSum(entry, accountCode, side, subAccountCode);
    const amountOf = (paid: Paid) => paid.amountMinor;
    const capture = (voucher: Voucher) =>
      summary.unplacedCaptures.find(
        (each) => each.paymentAttemptId === voucher.paymentAttemptId,
      )?.amount.amountMinor ?? 0;
    const sales = summary.tenders.reduce(
      (total, each) => total + each.amount.amountMinor,
      0,
    );
    expect(sales).toBe(amountOf(open) + amountOf(won) + amountOf(lost));
    // Each open chargeback waits in 未収入金; the won one comes back.
    expect(sum("other_receivables", "debit")).toBe(
      amountOf(open) + amountOf(won) + amountOf(lost),
    );
    expect(sum("other_receivables", "credit")).toBe(amountOf(won));
    // The money with no order is owed to its buyers: 預り金 until staff
    // refund it.
    expect(sum("deposits_received", "credit")).toBe(
      capture(refunded) + capture(byHand),
    );
    expect(sum("deposits_received", "debit")).toBe(capture(refunded));
    // 売掛金 of KOMOJU takes the sales, the money with no order and the won
    // chargeback, and gives the open chargebacks and the refund.
    expect(sum("accounts_receivable", "debit", "komoju")).toBe(
      sales + capture(refunded) + capture(byHand) + amountOf(won),
    );
    expect(sum("accounts_receivable", "credit", "komoju")).toBe(
      amountOf(open) + amountOf(won) + amountOf(lost) + capture(refunded),
    );
    const side = (which: "debit" | "credit") =>
      entry.lines
        .filter((each) => each.side === which)
        .reduce((total, each) => total + each.amount, 0);
    expect(side("debit")).toBe(side("credit"));

    // 4. The next day, in Kiritimati: the café loses the third chargeback,
    //    and staff make the second payment's order by hand. The day waits
    //    with both checks.
    await zone(SECOND_ZONE);
    await chargeback(admin, lost, "cb_lost", {
      state: "lost",
      at: new Date(),
    });
    await resolveCapture(byHand, "placed_by_hand");
    const secondClose = await closeKomojuDay(admin, "close_komoju_second");
    expect(secondClose.businessDate > firstClose.businessDate).toBe(true);
    await drainCommerceFeed(ORGANISATION_ID);
    const waiting = await waitingDay(shop, secondClose);
    expect(waiting.reason).toBe(
      booksReason("day_close", ["dispute_lost", "capture_placed"]),
    );
    const lostAmount = amountOf(lost);
    const byHandAmount = capture(byHand);
    expect(waiting.lines).toEqual([
      expect.objectContaining({
        accountCode: null,
        side: "debit",
        amount: lostAmount,
      }),
      expect.objectContaining({
        accountCode: "other_receivables",
        side: "credit",
        amount: lostAmount,
      }),
      expect.objectContaining({
        accountCode: "deposits_received",
        side: "debit",
        amount: byHandAmount,
      }),
      expect.objectContaining({
        accountCode: null,
        side: "credit",
        amount: byHandAmount,
      }),
    ]);
    // The owner books the loss as 雑損失 and the money of the order made by
    // hand as its online sale, and confirms.
    const confirmed = await books(
      shop,
      shop.owner,
      "POST",
      `/drafts/${waiting.draftId}/confirm`,
      {
        version: waiting.version,
        bookDate: waiting.bookDate,
        memo: waiting.memo,
        lines: [
          {
            accountCode: "miscellaneous_loss",
            side: "debit",
            amount: lostAmount,
          },
          {
            accountCode: "other_receivables",
            side: "credit",
            amount: lostAmount,
          },
          {
            accountCode: "deposits_received",
            side: "debit",
            amount: byHandAmount,
          },
          {
            accountCode: "sales",
            subAccountCode: "online",
            side: "credit",
            amount: byHandAmount,
            taxCategory: "sales_10",
          },
        ],
      },
    );
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    const secondMonth = await month(
      shop,
      shop.owner,
      secondClose.businessDate.slice(0, 7),
    );
    expect(
      secondMonth.drafts.filter(
        (each) => each.source.id === secondClose.closeId,
      ),
    ).toHaveLength(0);
    expect(dayEntries(secondMonth, secondClose)).toHaveLength(1);

    // 5. KOMOJU pays the first day into the bank in two parts, each less
    //    its fee. The admin names the bank account and uploads its file:
    //    each line waits for the fee of KOMOJU's statement.
    const paidDay = firstClose.businessDate;
    const owed =
      sum("accounts_receivable", "debit", "komoju") -
      sum("accounts_receivable", "credit", "komoju");
    const firstFee = 100;
    const secondFee = 50;
    const firstGross = Math.floor(owed / 2);
    const secondGross = owed - firstGross;
    expect(firstGross).toBeGreaterThan(firstFee);
    expect(secondGross).toBeGreaterThan(secondFee);
    const openOfKomoju = async () => {
      const read = await books(
        shop,
        shop.owner,
        "GET",
        "/open-items?accountCode=accounts_receivable&subAccountCode=komoju",
      );
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      const parsed = parseLedgerOpenItemList(read.body);
      if (!parsed.ok) throw new Error(JSON.stringify(read.body));
      return parsed.value.items.map((item) => ({
        bookDate: item.bookDate,
        source: item.source.kind,
        side: item.side,
        openAmount: item.openAmount,
      }));
    };
    /** What is still open of the paid day's 売掛金 of KOMOJU. */
    const openOfPaidDay = (items: Awaited<ReturnType<typeof openOfKomoju>>) =>
      items
        .filter(
          (item) =>
            item.bookDate === paidDay && item.source === "pantry.day_close",
        )
        .reduce(
          (total, item) =>
            total + (item.side === "debit" ? 1 : -1) * item.openAmount,
          0,
        );
    const openBefore = await openOfKomoju();
    expect(openOfPaidDay(openBefore)).toBe(owed);
    const bank = await books(shop, shop.owner, "POST", "/statement-accounts", {
      kind: "bank",
      name: "みずほ銀行 普通",
    });
    expect(bank.status, JSON.stringify(bank.body)).toBe(200);
    const statementPath = `/statements/bank-1/${paidDay.slice(0, 7)}`;
    const firstNet = firstGross - firstFee;
    const secondNet = secondGross - secondFee;
    const read = await uploadStatement(
      shop,
      shop.owner,
      statementPath,
      utf8Csv([
        ["日付", "摘要", "お引出し", "お預入れ", "残高"],
        [
          paidDay.replaceAll("-", "/"),
          "振込 KOMOJU",
          "",
          String(firstNet),
          String(1_000_000 + firstNet),
        ],
        [
          paidDay.replaceAll("-", "/"),
          "振込 KOMOJU 2",
          "",
          String(secondNet),
          String(1_000_000 + firstNet + secondNet),
        ],
      ]),
    );
    if (read.outcome !== "read") throw new Error("The bank file waits");
    const [firstLine, secondLine] = read.statement.lines;
    expect([firstLine?.state, secondLine?.state]).toEqual(["fee", "fee"]);

    // 6. The admin enters the fee of the first line while the ledger engine
    //    refuses each clearing link: the payout posts and its line matches,
    //    but the day stays open.
    const organisationId = parseOrganisationId(ORGANISATION_ID);
    if (!organisationId.ok) throw new Error("The Organisation id is invalid");
    const linkAway = await postProviderFee(
      {
        env: ledgerLinksAway(),
        db: organisationDatabase(ORGANISATION_ID),
        organisationId: organisationId.value,
      },
      {
        userId: owner.session.userId,
        lineId: firstLine!.lineId,
        request: { fee: firstFee, version: firstLine!.draftVersion! },
      },
    );
    expect(linkAway).toMatchObject({
      ok: false,
      error: { code: "books_unavailable" },
    });
    const afterLinkAway = (await statement(shop, shop.owner, statementPath))
      .lines;
    expect(afterLinkAway.map((line) => line.state)).toEqual(["matched", "fee"]);
    const openLinkAway = await openOfKomoju();
    expect(openOfPaidDay(openLinkAway)).toBe(owed);

    // 7. A second "Post the payouts" of the month finds the payout in the
    //    books and adds the links that it missed: the first payout's part
    //    of the day clears. A third post adds nothing more.
    await postPayouts(shop, shop.owner, paidDay.slice(0, 7));
    const openHealed = await openOfKomoju();
    expect(openOfPaidDay(openHealed)).toBe(owed - firstGross);
    await postPayouts(shop, shop.owner, paidDay.slice(0, 7));
    expect(await openOfKomoju()).toEqual(openHealed);

    // 8. The admin types the fee and the gross of the second line in the
    //    journal and confirms its row there, not on the fee route: the
    //    rest of the day clears, and no open line of the paid day stays.
    const secondRow = (
      await month(shop, shop.owner, paidDay.slice(0, 7))
    ).drafts.find((each) => each.source.id === secondLine!.lineId);
    if (secondRow === undefined) throw new Error("The second line has no row");
    const [own, feeLine, receivable] = secondRow.lines;
    const place = (line: typeof own) => ({
      accountCode: line!.accountCode!,
      ...(line!.subAccountCode === null
        ? {}
        : { subAccountCode: line!.subAccountCode }),
      memo: line!.memo,
    });
    const confirmedSecond = await books(
      shop,
      shop.owner,
      "POST",
      `/drafts/${secondRow.draftId}/confirm`,
      {
        version: secondRow.version,
        bookDate: secondRow.bookDate,
        memo: secondRow.memo,
        lines: [
          { ...place(own), side: "debit", amount: secondNet },
          { ...place(feeLine), side: "debit", amount: secondFee },
          { ...place(receivable), side: "credit", amount: secondGross },
        ],
      },
    );
    expect(confirmedSecond.status, JSON.stringify(confirmedSecond.body)).toBe(
      200,
    );
    const afterConfirm = (await statement(shop, shop.owner, statementPath))
      .lines;
    expect(afterConfirm.map((line) => line.state)).toEqual([
      "matched",
      "matched",
    ]);
    const openAfter = await openOfKomoju();
    expect(openAfter.filter((item) => item.bookDate <= paidDay)).toEqual([]);

    await writeArtifact("plan-110/books-day-close-payments.json", {
      journey: "books-day-close-payments",
      firstDay: {
        businessDate: firstClose.businessDate,
        disputes: summary.disputes.map(
          ({ change, provider, method, amount }) => ({
            change,
            provider,
            method,
            amount: amount.amountMinor,
          }),
        ),
        unplacedCaptures: summary.unplacedCaptures.map(
          ({ change, provider, amount }) => ({
            change,
            provider,
            amount: amount.amountMinor,
          }),
        ),
        entry: entry.lines.map((each) => ({
          account: each.accountCode,
          sub: each.subAccountCode,
          side: each.side,
          amount: each.amount,
          memo: each.memo,
        })),
      },
      secondDay: {
        businessDate: secondClose.businessDate,
        disputes: secondClose.summary.disputes.map((each) => each.change),
        unplacedCaptures: secondClose.summary.unplacedCaptures.map(
          (each) => each.change,
        ),
        waitingReason: waiting.reason,
        confirmed: confirmed.status,
      },
      komojuPayouts: {
        paidDay,
        owed,
        first: { gross: firstGross, fee: firstFee, route: "fee" },
        second: { gross: secondGross, fee: secondFee, route: "confirm" },
        openBefore,
        openWhenTheLinkCallFailed: openLinkAway,
        openAfterPostThePayouts: openHealed,
        openAfterTheConfirm: openAfter,
      },
    });
  },
);

/** The zones of the two days of the KOMOJU café: 25 hours apart. */
const FIRST_ZONE = "Pacific/Pago_Pago";
const SECOND_ZONE = "Pacific/Kiritimati";

/** A paid konbini order and the money that it took. */
type Paid = Readonly<{
  orderId: string;
  voucher: Voucher;
  amountMinor: number;
}>;

async function payKonbini(
  komoju: Awaited<ReturnType<typeof openKomojuShop>>["komoju"],
  name: string,
): Promise<Paid> {
  const paid = await payKonbiniOrder(komoju, name);
  const payment = await paymentOf(paid.orderId);
  return { ...paid, amountMinor: payment.amount.amountMinor };
}

/**
 * KOMOJU reports a chargeback of a paid order. Its webhook ends in this
 * engine command, which the journey sends with the operator token.
 */
async function chargeback(
  admin: CommerceAdminClient,
  paid: Paid,
  reference: string,
  report: Readonly<{ state: "open" | "won" | "lost"; at: Date }>,
): Promise<void> {
  const at = report.at.toISOString();
  const observed = await required(
    admin.observePaymentDispute({
      schemaVersion: "commerce.observe-payment-dispute.v1",
      organisationId: ORGANISATION_ID,
      merchantId: MERCHANT,
      providerDeliveryId: `delivery_${reference}_${report.state}`,
      receivedAt: at,
      checkoutId: paid.voucher.checkoutId,
      paymentAttemptId: paid.voucher.paymentAttemptId,
      providerPaymentReference: paid.voucher.komojuPaymentId,
      providerDisputeReference: reference,
      amount: jpy(paid.amountMinor),
      reason: "fraudulent",
      evidenceReferences: [],
      lifecycle:
        report.state === "open"
          ? {
              state: "action_required",
              observedAt: at,
              responseDueAt: new Date(
                report.at.getTime() + 7 * 86_400_000,
              ).toISOString(),
            }
          : { state: report.state, resolvedAt: at },
    }),
  );
  expect(observed.outcome, JSON.stringify(observed)).toBe("applied");
}

/** Staff record what they did for money with no order. */
async function resolveCapture(
  voucher: Voucher,
  resolution: "refunded" | "placed_by_hand",
): Promise<void> {
  await required(
    adminClient().resolveUnplacedCapture(MERCHANT, voucher.paymentAttemptId, {
      schemaVersion: "commerce.resolve-unplaced-capture.v1",
      expectedRevision: 1,
      resolution,
    }),
  );
}

/** Staff close the KOMOJU café's day with an empty drawer. */
async function closeKomojuDay(
  admin: CommerceAdminClient,
  key: string,
): Promise<CommerceShopDayCloseV1> {
  // A day ends where its close begins, so a change in the same millisecond
  // as the close belongs to the next day. The engine's clock moves only
  // between requests, and under load it can stamp the last change and the
  // close with the same time. Staff never close in the same millisecond as
  // their last change, so the journey waits a moment before it closes.
  await new Promise((resolve) => setTimeout(resolve, 5));
  const closed = await required(
    admin.closeShopDay({
      merchantId: MERCHANT,
      idempotencyKey: key,
      countedCash: jpy(0),
      cashPaidOut: jpy(0),
      nextFloat: jpy(0),
    }),
  );
  if (closed.outcome !== "applied") throw new Error(JSON.stringify(closed));
  return required(admin.readShopDayClose(MERCHANT, closed.receipt.resource.id));
}

/** The sum of the lines of an entry on one account, side and sub-account. */
function lineSum(
  entry: LedgerEntry,
  accountCode: string,
  side: "debit" | "credit",
  subAccountCode: string | null,
): number {
  return entry.lines
    .filter(
      (each) =>
        each.accountCode === accountCode &&
        each.side === side &&
        each.subAccountCode === subAccountCode,
    )
    .reduce((sum, each) => sum + each.amount, 0);
}

function adminClient(): CommerceAdminClient {
  return new CommerceAdminClient({
    baseUrl: "http://commerce.test",
    serviceToken: "commerce-e2e-token",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
}

/** The counter of a shop that charges no consumption tax. */
async function noTaxCounter(
  admin: CommerceAdminClient,
  shop: Shop,
): Promise<void> {
  const stock = await required(admin.readStockSnapshot(shop.merchantId));
  const channelId = stock.commerce.resources.salesChannels[0]?.id ?? "";
  await publishCashCounter(
    admin,
    {
      merchantId: shop.merchantId,
      organisationId: shop.organisationId,
      locationId: shop.locationId,
      channelId,
      configurationId: "pos_cfg_dayclose-exempt",
      publishedBy: shop.owner.identity.userId,
    },
    { basisPoints: 0, expectedRevision: 1 },
  );
}

/**
 * The Close the day sheet's read (no body), or its close as the Portal sends
 * it: the operation `shop_day.close` (FND-12).
 */
function sheet(
  shop: Pick<Shop, "base">,
  person: Shop["staff"],
  method: "GET" | "POST",
  input?: unknown,
  idempotencyKey?: string,
): Promise<Readonly<{ status: number; body: unknown }>> {
  return method === "GET"
    ? send(`${shop.base}/bakes/shop-day`, person.session, "GET")
    : send(
        `${shop.base}/operations/shop_day.close`,
        person.session,
        "POST",
        { input },
        idempotencyKey,
      );
}

/** The open day as the operator's sheet reads it. */
async function openDay(shop: Pick<Shop, "base" | "staff">) {
  const read = await sheet(shop, shop.staff, "GET");
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const day = parseShopDayView(read.body);
  if (day.state !== "open") throw new Error(`The day is ${day.state}`);
  return day;
}

function closedDay(body: unknown): CommerceShopDayCloseV1 {
  const day = parseShopDayView(body);
  if (day.state !== "closed") throw new Error(`The day is ${day.state}`);
  return day.close as CommerceShopDayCloseV1;
}

/** The second shop closes on the engine client, as a shop's own app would. */
async function closeDay(
  admin: CommerceAdminClient,
  shop: Shop,
  cash: Readonly<{
    openingFloat?: number;
    countedCash: number;
    cashPaidOut: number;
    nextFloat: number;
  }>,
): Promise<CommerceShopDayCloseV1> {
  const closed = await required(
    admin.closeShopDay({
      merchantId: shop.merchantId,
      idempotencyKey: `close_${shop.merchantId}`,
      countedCash: jpy(cash.countedCash),
      cashPaidOut: jpy(cash.cashPaidOut),
      nextFloat: jpy(cash.nextFloat),
      ...(cash.openingFloat === undefined
        ? {}
        : { openingFloat: jpy(cash.openingFloat) }),
    }),
  );
  expect(closed.outcome).toBe("applied");
  const closes = await required(
    admin.readShopDay(shop.merchantId).then(async (day) => {
      if (!day.ok) return day;
      const closeId = day.value.newestCloseId;
      if (closeId === null) throw new Error("The day has no close");
      return admin.readShopDayClose(shop.merchantId, closeId);
    }),
  );
  return closes;
}

function dayCloseMessage(
  organisationId: string,
  closeId: string,
): BooksDayCloseQueueMessage {
  const organisation = parseOrganisationId(organisationId);
  const requestId = parseRequestId(
    `request_day_${crypto.randomUUID().replaceAll("-", "")}`,
  );
  if (!organisation.ok || !requestId.ok) throw new Error("Invalid message");
  return createBooksDayCloseQueueMessage({
    requestId: requestId.value,
    receivedAt: Date.now(),
    organisationId: organisation.value,
    closeId,
  });
}

/** The Worker's bindings with a ledger engine that does not answer. */
function ledgerAway(): typeof env {
  return new Proxy(env, {
    get(target, key, receiver) {
      if (key === "LEDGER")
        return {
          fetch: () => Promise.reject(new Error("The ledger engine is away")),
        };
      return Reflect.get(target, key, receiver) as unknown;
    },
  });
}

/**
 * The Worker's bindings with a ledger engine that refuses each clearing
 * link and answers every other call.
 */
function ledgerLinksAway(): typeof env {
  return new Proxy(env, {
    get(target, key, receiver) {
      if (key === "LEDGER")
        return {
          fetch: (request: Request) =>
            request.method === "POST" &&
            new URL(request.url).pathname.endsWith("/clearings")
              ? Promise.reject(new Error("The ledger engine is away"))
              : env.LEDGER.fetch(request),
        };
      return Reflect.get(target, key, receiver) as unknown;
    },
  });
}

function dayEntries(
  view: BooksMonthView,
  close: CommerceShopDayCloseV1,
): readonly LedgerEntry[] {
  return view.entries.filter(
    (each) =>
      each.source.kind === "pantry.day_close" &&
      each.source.id === close.closeId,
  );
}

/** The entry of the day, once the queue consumer has posted it. */
async function postedDay(
  shop: BooksShop,
  close: CommerceShopDayCloseV1,
): Promise<LedgerEntry> {
  let found: LedgerEntry | undefined;
  await expect
    .poll(
      async () => {
        const entries = dayEntries(
          await month(shop, shop.owner, close.businessDate.slice(0, 7)),
          close,
        );
        found = entries[0];
        return entries.length;
      },
      { timeout: 30_000, interval: 500 },
    )
    .toBe(1);
  return found!;
}

/** The row of the day that waits, once the queue consumer has made it. */
async function waitingDay(shop: BooksShop, close: CommerceShopDayCloseV1) {
  let found: BooksMonthView["drafts"][number] | undefined;
  await expect
    .poll(
      async () => {
        const drafts = (
          await month(shop, shop.owner, close.businessDate.slice(0, 7))
        ).drafts.filter(
          (each) =>
            each.source.kind === "pantry.day_close" &&
            each.source.id === close.closeId,
        );
        found = drafts[0];
        return drafts.length;
      },
      { timeout: 30_000, interval: 500 },
    )
    .toBe(1);
  return found!;
}
