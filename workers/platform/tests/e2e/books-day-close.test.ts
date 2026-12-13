// Plan 110 phase 2: the books post a day that the shop closed. A café sells
// two cookies and a milk tea for cash at the Register and gives one cookie
// back in cash. The barista closes the shop's first day on the Close the day
// sheet: a viewer gets no day and closes nothing, and a cash sale after the
// barista's read refuses the close, so the barista counts again. The drawer
// started with a float of ¥1,000; ¥500 went on milk, and the count is ¥100
// less than the drawer should hold. A repeat of the request answers the same
// close, and a second close of the day is refused. The feed drain puts the
// close on the event queue, and the queue consumer posts one entry with the
// close as its source. While the ledger engine does not answer, the day
// waits for a retry and nothing is posted. The entry keeps the tax of each
// receipt (積上げ), and the drawer holds the next float in the books. A second
// delivery posts nothing more. A second shop charges no consumption tax at
// its counter: Books does not post a sale at 0%, so the day waits as a row
// with its reason; the owner confirms it with the account they choose. The
// artifact is `output/plan-110/books-day-close.json`.
//
// The second journey closes a day through the chat agent (slice 3b). The
// owner asks: the agent reads the day and stages a card with the owner's
// count, and nothing closes. A viewer cannot confirm the card. The barista's
// own card waits while a customer pays in cash, so its confirmation is
// refused and the day stays open; the barista's fresh card closes the day,
// and the books post it. A card for a closed day is refused and staged
// nothing. The model answers from a script and only chooses the tool call;
// product code reads the day, stages the card and closes the day. The
// artifact is `output/plan-110/books-day-close-agent.json`.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import type { CommerceShopDayCloseV1 } from "@kiji-kinetics/commerce-client";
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
import { createAccessGrant } from "@kiji-kinetics/authority/data/access-grants";
import { parseOrganisationId, parseRequestId } from "@kiji-kinetics/kernel/ids";
import { ledgerLocalDate } from "@kiji-kinetics/ledger-contracts";
import type { LedgerEntry } from "@kiji-kinetics/ledger-contracts";

import { parseShopDayView } from "@kiji-kinetics/kitchen-control-api";

import { writeArtifact } from "./bake-support";
import { books, month, toolValue, view } from "./books-support";
import { required } from "./cafe-order-support";
import { draftAction, onlyDraft } from "./chat-journey-support";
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
import { installMemoryFixture, joinMember } from "./memory-support";
import { fixtureDatabase } from "./organisation-database";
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

type Shop = Awaited<ReturnType<typeof setupRegisterShop>>;

it(
  "posts a closed day from the feed through the queue of Books, retries while the ledger engine is away, and makes a row that waits for a sale at 0%",
  { timeout: 300_000 },
  async (): Promise<void> => {
    // 1. The café opens its books and its hours, and sells for cash.
    const shop = await setupRegisterShop("dayclose");
    const admin = adminClient();
    await required(admin.setShopHours(shop.merchantId, { hours: HOURS }));
    await setUpBooks(shop);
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
      countedCashMinor: 0,
      cashPaidOutMinor: 0,
      nextFloatMinor: 0,
      openingFloatMinor: 0,
      expectedBeforePaidOutMinor: 0,
    });
    expect(viewerClose.status).toBe(403);
    expect(viewerClose.body).toMatchObject({ error: "bake_role_insufficient" });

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
      countedCashMinor: counted,
      cashPaidOutMinor: 500,
      nextFloatMinor: 300,
      openingFloatMinor: openingFloat,
      expectedBeforePaidOutMinor: open.expectedBeforePaidOutMinor,
    };
    const closeKey = `close_${shop.merchantId}`;
    const closed = await sheet(shop, staff, "POST", cash, closeKey);
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    const close = closedDay(closed.body);
    expect(close.openingFloat).toEqual(jpy(openingFloat));
    expect(close.summary.cash.openingFloat).toEqual(jpy(openingFloat));
    expect(close.expectedCash).toEqual(jpy(expected));
    expect(close.difference.amountMinor).toBe(-100);
    // The same request again answers the same close; the sheet reads the
    // day as closed; a second close of the day is refused.
    const repeat = await sheet(shop, staff, "POST", cash, closeKey);
    expect(repeat.status).toBe(200);
    expect(closedDay(repeat.body)).toEqual(close);
    const after = await sheet(shop, staff, "GET");
    expect(parseShopDayView(after.body)).toEqual({ state: "closed", close });
    const second = await sheet(shop, staff, "POST", {
      ...cash,
      openingFloatMinor: undefined,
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
    const drained = await drainCommerceFeed(shop.organisationId);
    expect(drained.kind).toBe("drained");
    const entry = await postedDay(shop, close);
    expect(entry.actor).toEqual({ kind: "app", id: "books.day_close" });
    expect(entry.bookDate).toBe(close.businessDate);
    const line = (
      accountCode: string,
      side: "debit" | "credit",
      subAccountCode: string | null = null,
    ) =>
      entry.lines
        .filter(
          (each) =>
            each.accountCode === accountCode &&
            each.side === side &&
            each.subAccountCode === subAccountCode,
        )
        .reduce((sum, each) => sum + each.amount, 0);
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

    // 7. A second shop charges no consumption tax at its counter. Books
    //    does not post a sale at 0%: the day waits with its reason.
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
    const exemptClose = await closeDay(admin, exempt, {
      countedCash: plainAmount,
      cashPaidOut: 0,
      nextFloat: plainAmount,
    });
    expect(exemptClose.summary.sales).toEqual([
      {
        channel: "counter",
        ratePercent: 0,
        amount: jpy(plainAmount),
        tax: jpy(0),
      },
    ]);
    await drainCommerceFeed(exempt.organisationId);
    const waiting = await waitingDay(exempt, exemptClose);
    expect(waiting.reason).toBe(booksReason("day_close", ["rate"]));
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
    ]);
    // The owner books the sale as sales outside the tax and confirms.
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
    expect(dayEntries(exemptMonth, exemptClose)).toHaveLength(1);
    // A later delivery of the confirmed day posts nothing more.
    expect(
      await receiveClosedDay({
        env,
        message: dayCloseMessage(exempt.organisationId, exemptClose.closeId),
      }),
    ).toEqual({ kind: "done", outcome: "posted" });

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
        waitingReason: waiting.reason,
        confirmed: confirmed.status,
      },
    });
  },
);

it(
  "the chat agent reads the day and proposes its close on a card: a viewer cannot confirm it, a sale since the card refuses it, and a fresh card closes the day that the books post",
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
    await setUpBooks(shop);
    await sellForCash(barista.session, organisationId, locationId, [
      COOKIE_ENTRY,
    ]);

    // 2. The owner asks. The agent reads the day as the sheet shows it.
    const read = installScriptedModel({
      READDAY: {
        tool: "shop_day_read",
        args: {},
        ask: ["cafe.shop_day.read"],
      },
    });
    await scriptedChat(fixture, owner, "READDAY");
    const agentDay = parseShopDayView(
      toolValue(lastScriptedOutput(read, "READDAY")),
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
    if (agentDay.state !== "open") throw new Error("The day is not open");
    expect(agentDay.firstClose).toBe(true);

    // The agent proposes the close with the owner's count: a float of
    // ¥1,000, ¥500 paid out for milk, ¥300 for tomorrow, and ¥630 over.
    const openingFloat = 1_000;
    const paidOut = 500;
    const expectedSeen =
      openingFloat + agentDay.expectedBeforePaidOutMinor - paidOut;
    const count = (counted: number) => ({
      countedCashMinor: counted,
      cashPaidOutMinor: paidOut,
      nextFloatMinor: 300,
      openingFloatMinor: openingFloat,
    });
    const proposals = installScriptedModel({
      CLOSEOWNER: {
        tool: "shop_day_close_propose",
        args: count(expectedSeen + 630),
        ask: ["cafe.shop_day.close"],
      },
      CLOSESTALE: {
        tool: "shop_day_close_propose",
        args: count(expectedSeen - 570),
        ask: ["cafe.shop_day.close"],
      },
    });
    const ownerChat = await scriptedChat(fixture, owner, "CLOSEOWNER");
    expect(lastScriptedOutput(proposals, "CLOSEOWNER")).toContain(
      "configuration_drafted",
    );
    const yen = (amount: number) => `¥${amount.toLocaleString("en")}`;
    const ownerCard = await onlyDraft(fixture, owner, ownerChat);
    expect(ownerCard).toMatchObject({
      state: "pending",
      actionLabel: "Close the day",
      staffMayConfirm: true,
    });
    expect(ownerCard.summary).toContain(
      `Counted cash ${yen(expectedSeen + 630)}`,
    );
    expect(ownerCard.summary).toContain(`cash paid out ${yen(paidOut)}`);
    expect(ownerCard.summary).toContain(`float for tomorrow ${yen(300)}`);
    expect(ownerCard.summary).toContain(
      `The drawer should hold ${yen(expectedSeen)}: ¥630 over.`,
    );
    expect((await openDay(shop)).state).toBe("open");

    // 3. A viewer cannot confirm the card; the day stays open.
    const byViewer = await draftAction(
      fixture,
      viewer,
      ownerChat,
      ownerCard,
      "confirm",
    );
    expect(byViewer.status).not.toBe(200);
    expect((await openDay(shop)).state).toBe("open");

    // 4. The barista asks for a card with their count, then a customer
    //    pays a milk tea in cash. The card's expected cash no longer holds:
    //    the confirmation is refused, the card settles as refused and the
    //    day stays open.
    //    A barista chats from the Register page, and the owner gives the
    //    operators the capability of the close.
    await grantOperatorsTheClose(organisationId);
    const register = registerObservation("Empty");
    const staleChat = await scriptedChat(
      fixture,
      barista,
      "CLOSESTALE",
      register,
    );
    const staleCard = await onlyDraft(fixture, barista, staleChat);
    expect(staleCard.summary).toContain(": ¥570 short.");
    await sellForCash(barista.session, organisationId, locationId, [
      DRINK_ENTRY,
    ]);
    const stale = await draftAction(
      fixture,
      barista,
      staleChat,
      staleCard,
      "confirm",
    );
    expect(stale.status).toBe(409);
    const staleBody: unknown = await stale.json();
    expect(staleBody).toMatchObject({ error: "shop_day_changed" });
    expect(await onlyDraft(fixture, barista, staleChat)).toMatchObject({
      state: "settled",
      receiptCode: "shop_day_changed",
    });
    const after = await openDay(shop);
    expect(after.expectedBeforePaidOutMinor).toBeGreaterThan(
      agentDay.expectedBeforePaidOutMinor,
    );

    // 5. The barista counts again. The fresh card has the new figure, and
    //    its confirmation closes the day with the count that matches.
    const expectedNow =
      openingFloat + after.expectedBeforePaidOutMinor - paidOut;
    const fresh = installScriptedModel({
      CLOSEFRESH: {
        tool: "shop_day_close_propose",
        args: count(expectedNow),
        ask: ["cafe.shop_day.close"],
      },
    });
    const freshChat = await scriptedChat(
      fixture,
      barista,
      "CLOSEFRESH",
      register,
    );
    expect(lastScriptedOutput(fresh, "CLOSEFRESH")).toContain(
      "configuration_drafted",
    );
    const freshCard = await onlyDraft(fixture, barista, freshChat);
    expect(freshCard.summary).toContain(
      `The drawer should hold ${yen(expectedNow)}: matches.`,
    );
    const confirmed = await draftAction(
      fixture,
      barista,
      freshChat,
      freshCard,
      "confirm",
    );
    expect(confirmed.status, await confirmed.clone().text()).toBe(200);
    expect(await confirmed.json()).toMatchObject({
      draft: { state: "settled", receiptCode: "accepted" },
    });
    const closedRead = await sheet(shop, barista, "GET");
    const close = closedDay(closedRead.body);
    expect(close.openingFloat).toEqual(jpy(openingFloat));
    expect(close.cashPaidOut).toEqual(jpy(paidOut));
    expect(close.expectedCash).toEqual(jpy(expectedNow));
    expect(close.countedCash).toEqual(jpy(expectedNow));
    expect(close.difference.amountMinor).toBe(0);
    expect(close.nextFloat).toEqual(jpy(300));

    // 6. A card for the closed day is refused and stages nothing.
    const again = installScriptedModel({
      CLOSEAGAIN: {
        tool: "shop_day_close_propose",
        args: count(expectedNow),
        ask: ["cafe.shop_day.close"],
      },
    });
    await scriptedChat(fixture, owner, "CLOSEAGAIN");
    const refusedAgain = lastScriptedOutput(again, "CLOSEAGAIN");
    expect(refusedAgain).toContain("The shop closed this day already.");
    expect(refusedAgain).not.toContain("configuration_drafted");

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
      ownerCard: {
        summary: ownerCard.summary,
        actionLabel: ownerCard.actionLabel,
      },
      viewerConfirm: byViewer.status,
      staleCard: { summary: staleCard.summary, confirm: staleBody },
      freshCard: { summary: freshCard.summary, confirm: confirmed.status },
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

/** The capability of the close for each operator, as the owner grants it. */
async function grantOperatorsTheClose(
  organisationId: Shop["organisationId"],
): Promise<void> {
  const granted = await createAccessGrant({
    db: fixtureDatabase(),
    organisationId,
    grantId: `grant_dayclose_${crypto.randomUUID().replaceAll("-", "")}`,
    subject: { kind: "organisation_role", role: "operator" },
    target: {
      kind: "platform_capability",
      capabilityId: "cafe.shop_day.close",
      capabilityVersion: 1,
    },
    provenance: {
      kind: "baseline",
      profile: "read_and_propose",
      profileVersion: 1,
      materializationReceiptId: `receipt_dayclose_${organisationId}`,
    },
    now: Date.now(),
  });
  if (!granted.ok) throw new Error(`The grant failed: ${granted.error.code}`);
}

function adminClient(): CommerceAdminClient {
  return new CommerceAdminClient({
    baseUrl: "http://commerce.test",
    serviceToken: "commerce-e2e-token",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
}

async function setUpBooks(
  shop: Pick<Shop, "organisationId" | "owner">,
): Promise<void> {
  const today = ledgerLocalDate(new Date().toISOString(), "Asia/Tokyo");
  const setUp = await books(shop, shop.owner, "POST", "/setup", {
    form: "company",
    businessYearStartMonth: 4,
    firstMonth: today.slice(0, 7),
    taxMethod: "standard",
    openingMemo: "Opening balances",
    openingLines: [
      { accountCode: "ordinary_deposits", side: "debit", amount: 1_000_000 },
      { accountCode: "capital_stock", side: "credit", amount: 1_000_000 },
    ],
  });
  expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
  expect((await view(shop, shop.owner)).state).toBe("set_up");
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

/** The Close the day sheet's read (no body) or close, as the Portal sends it. */
function sheet(
  shop: Pick<Shop, "base">,
  person: Shop["staff"],
  method: "GET" | "POST",
  body?: unknown,
  idempotencyKey?: string,
): Promise<Readonly<{ status: number; body: unknown }>> {
  return method === "GET"
    ? send(`${shop.base}/bakes/shop-day`, person.session, "GET")
    : send(
        `${shop.base}/bakes/shop-day/close`,
        person.session,
        "POST",
        body,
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
  shop: Pick<Shop, "organisationId" | "owner">,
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
async function waitingDay(shop: Shop, close: CommerceShopDayCloseV1) {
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
