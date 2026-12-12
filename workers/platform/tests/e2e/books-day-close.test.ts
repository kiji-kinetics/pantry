// Plan 110 phase 2: the books post a day that the shop closed. A café sells
// two cookies and a milk tea for cash at the Register, gives one cookie back
// in cash, pays ¥500 for milk from the drawer and counts ¥100 less than the
// drawer should hold. The engine closes the day; the feed drain puts the
// close on the event queue, and the queue consumer posts one entry with the
// close as its source. While the ledger engine does not answer, the day
// waits for a retry and nothing is posted. The entry keeps the tax of each
// receipt (積上げ), and the drawer holds the next float in the books. A second
// delivery posts nothing more. A second shop charges no consumption tax at
// its counter: Books does not post a sale at 0%, so the day waits as a row
// with its reason; the owner confirms it with the account they choose. The
// artifact is `output/plan-110/books-day-close.json`.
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
import { parseOrganisationId, parseRequestId } from "@kiji-kinetics/kernel/ids";
import { ledgerLocalDate } from "@kiji-kinetics/ledger-contracts";
import type { LedgerEntry } from "@kiji-kinetics/ledger-contracts";

import { writeArtifact } from "./bake-support";
import { books, month, view } from "./books-support";
import { required } from "./cafe-order-support";
import { drainCommerceFeed } from "./commerce-support";
import {
  COOKIE_ENTRY,
  DRINK_ENTRY,
  portalCounterTransports,
  publishCashCounter,
  sellForCash,
  setupRegisterShop,
} from "./counter-register-support";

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

    // 2. The day as the engine sees it before the close.
    const open = await required(admin.readShopDay(shop.merchantId));
    const { summary } = open;
    const cashSales = summary.cash.sales.amountMinor;
    const cashRefunds = summary.cash.refunds.amountMinor;
    const counterSales = summary.sales.find(
      (each) => each.channel === "counter" && each.ratePercent === 10,
    );
    if (counterSales === undefined) throw new Error("No counter sales at 10%");
    expect(summary.exceptions).toEqual([]);
    expect(cashRefunds).toBe(cookie.quote?.amount.amountMinor);

    // 3. The owner closes the day: ¥500 paid for milk from the drawer, ¥100
    //    short in the count, and a float of ¥300 for tomorrow; the rest goes
    //    to the safe. The drawer started the day with no float.
    const expected = cashSales - cashRefunds - 500;
    const counted = expected - 100;
    const close = await closeDay(admin, shop, {
      countedCash: counted,
      cashPaidOut: 500,
      nextFloat: 300,
    });
    expect(close.difference.amountMinor).toBe(-100);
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
    // The drawer holds the next float in the books, as in the shop.
    expect(
      line("cash", "debit", "drawer") - line("cash", "credit", "drawer"),
    ).toBe(close.nextFloat.amountMinor);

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
          expected: close.expectedCash.amountMinor,
          counted,
          difference: close.difference.amountMinor,
          paidOut: 500,
          nextFloat: close.nextFloat.amountMinor,
        },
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

function adminClient(): CommerceAdminClient {
  return new CommerceAdminClient({
    baseUrl: "http://commerce.test",
    serviceToken: "commerce-e2e-token",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
}

async function setUpBooks(shop: Shop): Promise<void> {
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
  shop: Shop,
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
