// Plan 106: a café records when a product sells out and the customers who
// still ask for it. The shop has five weeks of Register sales before a
// Saturday (more than 1,000 orders, so the old limit of the product sales
// would refuse). On the Saturday a week before, the matcha cookies do not sell
// out: three Register sales take 7 of 10, and 3 leave as waste at close. On
// the Saturday the cookies sell out at 10:00 through real Register sales,
// staff record three asks (and take one wrong tap back), a bake at 11:30
// brings the cookies back, staff mark the sesame latte sold out at 13:00, and
// the leftover cookies leave as waste at close. The sell-out read gives both
// periods off sale, the asks, the pieces sold before the sell-out, the waste,
// and the shop's Saturday order curve. Only a read that asks for them gives
// each product's own Saturday curve (D6), and its day rows are the same: the
// cookie curve keeps the Saturday a week before and leaves out the Saturday of
// the sell-out, so a read of the Saturday and a read of the week before give
// the same cookie curve. The product sales read still answers for the day. An
// ask for a product on sale is refused.
//
// The history is one real Register sale and copies of its order row, each with
// its own id and time: each Register sale reads every order of the merchant,
// so 1,000 real sales take ten minutes. The reads under test read only the
// order rows, so a copy is the same input to them as a sale. The Friday
// before the Saturday has no orders, so that the product sales read (which
// looks one day back for accepted checkouts) meets only real sales.
//
// Set SELL_OUT_ARTIFACT_DIR to keep the read as JSON; the file repeats byte
// for byte for the same commit.
import {
  commerceCommandInput,
  parseReconcileInventoryCommand,
  type CommerceAdminClient,
  type CommerceSellOutReportV1,
} from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import type { CommerceDatabase } from "../src/database.ts";

import {
  LOCATION,
  jpy,
  merchantId,
  organisationId,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import { copyPastSales } from "./fixture-worker/journeys/past-sales-fixture.ts";
import { publishMenuRegister } from "./register-desk.ts";

const MENU = "menu_cafe_main";
const TIME_ZONE = "Asia/Tokyo";
const TEA = "menu_entry_ginger_milk_tea";
const TEA_VARIANT = "variant_ginger_milk_tea";
const COOKIE = "menu_entry_matcha_cookie";
const COOKIE_VARIANT = "variant_matcha_cookie";
const COOKIE_ITEM = "inventory_matcha_cookie";
const LATTE_VARIANT = "variant_sesame_latte";
const LOTS_EXPIRE = "2036-08-21T00:00:00.000Z";
/** Five weeks of teas before the Saturday, less its Friday: 34 days of 30. */
const HISTORY_DAYS = 35;
const TEAS_A_DAY = 30;
const SATURDAY = "2026-08-15";
const LAST_SATURDAY = shiftDate(SATURDAY, -7);
/** The cookie sales of the Saturday a week before, none of which sells out. */
const LAST_SATURDAY_COOKIES = [
  ["09:10", 2],
  ["13:40", 3],
  ["15:20", 2],
] as const;

it(
  "reads a Saturday's sell-outs, asks and waste after more than 1,000 orders",
  { timeout: 600_000 },
  sellOutJourney,
);

async function sellOutJourney(): Promise<void> {
  const shop = new Shop();
  shop.at("2026-07-10", "07:00");
  const backend = await startBackend({ now: () => shop.now() });
  shop.admin = backend.admin;
  shop.database = backend.database;
  const evidence: Evidence = { merchantId };
  try {
    await shop.openRegister();
    // Enough of every tea input for the five weeks.
    await shop.receiveRecipeInputs(
      "recipe_ginger_milk_tea",
      HISTORY_DAYS * TEAS_A_DAY + 10,
    );
    const startingCookies = await shop.available(COOKIE_ITEM);
    if (startingCookies > 0)
      await shop.discard(COOKIE_ITEM, startingCookies, "waste");

    const historyTimes: string[] = [];
    for (let index = HISTORY_DAYS; index >= 2; index -= 1)
      for (let tea = 0; tea < TEAS_A_DAY; tea += 1)
        historyTimes.push(
          localInstant(shiftDate(SATURDAY, -index), clockAt(8 * 60 + tea * 15)),
        );
    const [firstTime, ...copyTimes] = historyTimes;
    shop.at(shiftDate(SATURDAY, -HISTORY_DAYS), "08:00");
    expect(firstTime).toBe(shop.now());
    const firstSale = await shop.sell(TEA, 1);
    shop.copyOrder(firstSale, copyTimes);

    // The Saturday a week before: 10 cookies, 7 sold, 3 left at close.
    shop.at(LAST_SATURDAY, "07:30");
    await shop.receive(
      COOKIE_ITEM,
      { amount: 10, scale: 0 },
      "last_saturday_tray",
    );
    for (const [time, pieces] of LAST_SATURDAY_COOKIES) {
      shop.at(LAST_SATURDAY, time);
      await shop.sell(COOKIE, pieces, { handOver: true });
    }
    shop.at(LAST_SATURDAY, "17:00");
    await shop.discard(COOKIE_ITEM, 3, "waste");
    expect(await shop.available(COOKIE_ITEM)).toBe(0);

    // Saturday. The first tray of cookies comes out of the oven at 07:30.
    shop.at(SATURDAY, "07:30");
    await shop.receive(
      COOKIE_ITEM,
      { amount: 12, scale: 0 },
      "saturday_first_tray",
    );
    for (const [time, pieces] of [
      ["08:10", 2],
      ["08:40", 3],
      ["09:05", 2],
      ["09:30", 1],
      ["09:50", 2],
      ["10:00", 2],
    ] as const) {
      shop.at(SATURDAY, time);
      await shop.sell(COOKIE, pieces, { handOver: true });
      await shop.sell(TEA, 1);
    }
    expect(await shop.available(COOKIE_ITEM)).toBe(0);

    // Customers ask for cookies. One tap was a mistake, and Undo takes it back.
    for (const [time, askId] of [
      ["10:15", "ask_1015"],
      ["10:40", "ask_1040"],
      ["10:41", "ask_1041_wrong_tap"],
      ["11:00", "ask_1100"],
    ] as const) {
      shop.at(SATURDAY, time);
      expect(await shop.ask(askId, COOKIE_VARIANT)).toMatchObject({
        outcome: "applied",
        receipt: {
          commandKind: "record_sell_out_ask",
          resource: { kind: "sell_out_ask", id: askId, revision: 1 },
        },
      });
      if (askId === "ask_1041_wrong_tap")
        expect(await shop.withdraw(askId)).toMatchObject({
          outcome: "applied",
          receipt: { resource: { id: askId, revision: 2 } },
        });
    }
    expect(await shop.withdraw("ask_1041_wrong_tap")).toMatchObject({
      outcome: "rejected",
      error: { code: "resource_not_found" },
    });
    // The teas are on sale, so nobody can ask for one in vain.
    expect(await shop.ask("ask_tea", TEA_VARIANT)).toMatchObject({
      outcome: "rejected",
      error: { code: "resource_relationship_invalid", field: "ask.onSale" },
    });
    expect(await shop.ask("ask_1100", COOKIE_VARIANT)).toMatchObject({
      outcome: "rejected",
      error: { code: "resource_already_exists" },
    });

    // The second tray at 11:30 brings the cookies back.
    shop.at(SATURDAY, "11:30");
    await shop.receive(
      COOKIE_ITEM,
      { amount: 6, scale: 0 },
      "saturday_second_tray",
    );
    shop.at(SATURDAY, "12:10");
    await shop.sell(COOKIE, 2, { handOver: true });

    // The sesame latte has no stock count; staff mark it at 13:00.
    shop.at(SATURDAY, "13:00");
    await shop.markSoldOut(LATTE_VARIANT);
    shop.at(SATURDAY, "14:00");
    await shop.sell(TEA, 1);

    // At close, the four cookies left on the counter leave as waste.
    shop.at(SATURDAY, "17:00");
    await shop.discard(COOKIE_ITEM, 4, "waste");

    const window = dayWindow(SATURDAY);
    const readSellOuts = (date: string, productCurves?: boolean) =>
      required(
        shop.client.readSellOutReport(merchantId, {
          locationId: LOCATION,
          timeZone: TIME_ZONE,
          ...dayWindow(date),
          ...(productCurves === undefined ? {} : { productCurves }),
        }),
      );
    // A reader that does not ask gets the answer of an engine before D6.
    const report = await readSellOuts(SATURDAY);
    expect("productCurves" in report).toBe(false);
    const curvesReport = await readSellOuts(SATURDAY, true);
    const lastReport = await readSellOuts(LAST_SATURDAY, true);
    const cookie = report.days.find((row) => row.variantId === COOKIE_VARIANT);
    const latte = report.days.find((row) => row.variantId === LATTE_VARIANT);
    const tea = report.days.find((row) => row.variantId === TEA_VARIANT);
    expect(cookie).toMatchObject({
      localDate: SATURDAY,
      inventoryItemId: COOKIE_ITEM,
      soldPieces: 14,
      soldOut: [
        {
          at: localInstant(SATURDAY, "10:00"),
          backAt: localInstant(SATURDAY, "11:30"),
          source: "stock",
        },
      ],
      soldBeforePieces: 12,
      asks: 3,
      wastePieces: 4,
    });
    expect(latte).toMatchObject({
      localDate: SATURDAY,
      soldPieces: 0,
      soldOut: [
        { at: localInstant(SATURDAY, "13:00"), backAt: null, source: "mark" },
      ],
      asks: 0,
    });
    expect(tea).toMatchObject({ soldPieces: 7, soldOut: [], asks: 0 });
    expect(report.truncated).toBe(false);
    expect(report.ordersWithoutLocation).toBe(0);
    const saturdays = report.orderCurves.find((curve) => curve.weekday === 6);
    // Five Saturdays of history and this one.
    expect(saturdays?.days).toBe(6);
    expect(total(saturdays?.halfHourOrders ?? [])).toBe(
      5 * TEAS_A_DAY + LAST_SATURDAY_COOKIES.length + 14,
    );
    // The Fridays never saw a cookie, but their teas count.
    expect(report.orderCurves.find((curve) => curve.weekday === 5)?.days).toBe(
      4,
    );

    // The product curves (D6) add nothing else: the same day rows and curves.
    const { productCurves: _curves, ...withoutCurves } = curvesReport;
    expect(withoutCurves).toEqual(report);
    // The teas never sold out, so every Saturday counts. The cookies sold out
    // on the Saturday, so only the Saturday a week before counts, with its 7
    // pieces and not the Saturday's 14.
    const productCurve = (
      read: CommerceSellOutReportV1,
      variantId: string,
      weekday: number,
    ) =>
      read.productCurves?.find(
        (curve) => curve.variantId === variantId && curve.weekday === weekday,
      );
    const teaSaturdays = productCurve(curvesReport, TEA_VARIANT, 6);
    expect(teaSaturdays).toMatchObject({
      days: 6,
      soldPieces: 5 * TEAS_A_DAY + 7,
    });
    const cookieSaturdays = productCurve(curvesReport, COOKIE_VARIANT, 6);
    expect(cookieSaturdays?.days).toBe(1);
    expect(cookieSaturdays?.days).toBeLessThan(saturdays?.days ?? 0);
    // The day row of the Saturday a week before: its sales and no sell-out.
    const lastCookie = lastReport.days.find(
      (row) => row.variantId === COOKIE_VARIANT,
    );
    expect(lastCookie).toMatchObject({
      localDate: LAST_SATURDAY,
      soldOut: [],
      wastePieces: 3,
    });
    expect(cookieSaturdays?.soldPieces).toBe(lastCookie?.soldPieces);
    expect(total(cookieSaturdays?.halfHourPieces ?? [])).toBe(
      cookieSaturdays?.soldPieces,
    );
    // Each sale lands in the half hour of its local time.
    for (const [time, pieces] of LAST_SATURDAY_COOKIES)
      expect(cookieSaturdays?.halfHourPieces[halfHourOf(time)]).toBe(pieces);
    // The read of the week before sees the same cookie Saturdays: the
    // Saturday of the sell-out adds no day.
    expect(productCurve(lastReport, COOKIE_VARIANT, 6)).toEqual(
      cookieSaturdays,
    );
    // The sesame latte sold nothing and was marked, so it has no curve.
    expect(
      curvesReport.productCurves?.some(
        (curve) => curve.variantId === LATTE_VARIANT,
      ),
    ).toBe(false);

    // The product sales of the day still answer after 1,000 older orders.
    const sales = await required(
      shop.client.readProductSales(merchantId, window),
    );
    expect(sales.kind).toBe("reported");
    if (sales.kind === "reported") expect(sales.orderCount).toBe(14);

    evidence.report = report satisfies CommerceSellOutReportV1;
    evidence.curvesReport = curvesReport;
    evidence.lastSaturdayReport = lastReport;
    evidence.productSalesOrders =
      sales.kind === "reported" ? sales.orderCount : sales.reason;
  } finally {
    writeEvidence("SELL_OUT_ARTIFACT_DIR", "sell-out-journey", evidence);
    backend.close();
  }
}

/** The café on a clock that the journey moves, in Tokyo time. */
class Shop {
  admin: CommerceAdminClient | undefined;
  database: CommerceDatabase | undefined;
  #clock = 0;
  #step = 0;
  #sales = 0;

  get client(): CommerceAdminClient {
    if (this.admin === undefined) throw new Error("The shop is not open");
    return this.admin;
  }

  now(): string {
    return new Date(this.#clock).toISOString();
  }

  at(date: string, time: string): void {
    const next = Date.parse(localInstant(date, time));
    if (next < this.#clock) throw new Error(`The clock goes back to ${date}`);
    this.#clock = next;
  }

  async #base(name: string) {
    // The marks read gives the merchant revision without every order.
    const marks = await required(this.client.readSoldOutMarks(merchantId));
    return {
      merchantId,
      expectedMerchantRevision: marks.merchantRevision,
      idempotencyKey: `sell_out_${name}_${(this.#step += 1)}`,
    };
  }

  async openRegister(): Promise<void> {
    const published = await publishMenuRegister(this.client, {
      expectedRevision: null,
      cashEnabled: true,
      publishedAt: this.now(),
    });
    expect(published.revision).toBe(1);
  }

  /** Copies of one sale at later times, in the order of time. */
  copyOrder(orderId: string, times: readonly string[]): void {
    if (this.database === undefined) throw new Error("The shop is not open");
    copyPastSales(this.database, merchantId, orderId, times);
  }

  /** One Register sale, paid in cash; a pastry is handed over at once. */
  async sell(
    menuEntryId: string,
    pieces: number,
    options: Readonly<{ handOver?: boolean }> = {},
  ): Promise<string> {
    const sale = (this.#sales += 1);
    const checkoutId = `checkout_sale_${sale}`;
    const orderId = `order_sale_${sale}`;
    const paymentId = `payment_sale_${sale}`;
    const fulfillmentId = `fulfillment_sale_${sale}`;
    const rung = await required(
      this.client.createInPersonCheckout({
        ...(await this.#base(`ring_${sale}`)),
        pantryLocationId: LOCATION,
        posConfigurationRevision: 1,
        operatorIdentity: "operator_barista",
        terminalAssignmentRevision: null,
        buyer: { kind: "anonymous" },
        checkoutId,
        lines: [
          {
            cartLineId: `cart_line_${sale}`,
            checkoutLineId: `line_${sale}`,
            source: {
              kind: "menu",
              menuId: MENU,
              menuEntryId,
              modifierOptionIds: [],
            },
            quantity: { amount: pieces, scale: 0, unit: "each" },
          },
        ],
      }),
    );
    if (rung.outcome !== "applied")
      throw new Error(`Sale ${sale} refused: ${JSON.stringify(rung)}`);
    const quoted = await required(
      this.client.readCounterSale(merchantId, checkoutId),
    );
    const quote = quoted.checkout.lifecycle.quote;
    const paid = await required(
      this.client.recordCounterCashPayment({
        ...(await this.#base(`cash_${sale}`)),
        checkoutId,
        checkoutRevision: quoted.checkout.revision,
        quoteDigest: quote.quoteDigest,
        orderId,
        paymentId,
        fulfillmentId,
        cashReceived: jpy(quote.totals.total.amountMinor),
      }),
    );
    if (paid.outcome !== "applied")
      throw new Error(`Payment ${sale} refused: ${JSON.stringify(paid)}`);
    if (options.handOver === true)
      await this.#handOver(orderId, paymentId, fulfillmentId);
    return orderId;
  }

  async #handOver(orderId: string, paymentId: string, fulfillmentId: string) {
    const record = async () => {
      const snapshot = await required(this.client.readSnapshot(merchantId));
      const find = <T extends Readonly<{ id: string }>>(
        items: readonly T[],
        id: string,
      ): T => {
        const found = items.find((item) => item.id === id);
        if (found === undefined) throw new Error(`Missing ${id}`);
        return found;
      };
      return {
        order: find(snapshot.resources.orders, orderId),
        payment: find(snapshot.resources.payments, paymentId),
        fulfillment: find(snapshot.resources.fulfillments, fulfillmentId),
      };
    };
    const ready = await record();
    expectApplied(
      await required(
        this.client.markPickupReady({
          ...(await this.#base(`ready_${orderId}`)),
          orderId,
          orderRevision: ready.order.revision,
          fulfillmentId,
          fulfillmentRevision: ready.fulfillment.revision,
        }),
      ),
    );
    const done = await record();
    expectApplied(
      await required(
        this.client.completePickup({
          ...(await this.#base(`complete_${orderId}`)),
          orderId,
          orderRevision: done.order.revision,
          paymentId,
          paymentRevision: done.payment.revision,
          fulfillmentId,
          fulfillmentRevision: done.fulfillment.revision,
        }),
      ),
    );
  }

  async #position(itemId: string) {
    const stock = await required(this.client.readStockSnapshot(merchantId));
    const item = stock.commerce.resources.inventoryItems.find(
      (candidate) => candidate.id === itemId,
    );
    const position = stock.commerce.resources.inventoryPositions.find(
      (candidate) =>
        candidate.inventoryItemId === itemId &&
        candidate.locationId === LOCATION,
    );
    if (item === undefined || position?.balance.kind !== "accounted")
      throw new Error(`No accounted position for ${itemId}`);
    return { stock, item, position, balance: position.balance };
  }

  async available(itemId: string): Promise<number> {
    return (await this.#position(itemId)).balance.available.amount;
  }

  /** A delivery or a tray out of the oven, dated by the clock. */
  async receive(
    itemId: string,
    quantity: Readonly<{ amount: number; scale: number }>,
    name: string,
  ): Promise<void> {
    const { stock, item, position } = await this.#position(itemId);
    expectApplied(
      await required(
        this.client.receiveInventory({
          merchantId,
          expectedMerchantRevision: stock.commerce.merchantRevision,
          idempotencyKey: `receive_${name}_${itemId}`,
          purchase: { kind: "unlinked" },
          receiptId: `receipt_${name}`,
          receiptLineId: `${name}_${itemId}`,
          inventoryItemId: item.id,
          inventoryItemRevision: item.revision,
          inventoryPositionId: position.id,
          inventoryPositionRevision: position.revision,
          locationId: LOCATION,
          receivedQuantity: { ...quantity, unit: item.baseUnit },
          lot:
            item.tracking.kind === "aggregate"
              ? { kind: "not_tracked" }
              : {
                  kind: "tracked",
                  lotId: `lot_${name}_${itemId}`,
                  lotCode: `${name}-${itemId}`,
                  expiry: { kind: "expires", expiresAt: LOTS_EXPIRE },
                },
          receivedAt: this.now(),
        }),
      ),
    );
  }

  async receiveRecipeInputs(recipeId: string, servings: number) {
    const stock = await required(this.client.readStockSnapshot(merchantId));
    const recipe = stock.foodService.resources.recipeRevisions.find(
      (candidate) => candidate.recipeId === recipeId,
    );
    if (recipe === undefined) throw new Error(`No recipe ${recipeId}`);
    for (const input of recipe.inputs)
      await this.receive(
        input.inventoryItemId,
        {
          amount: input.quantity.amount * servings,
          scale: input.quantity.scale,
        },
        `stock_for_${recipeId}`,
      );
  }

  /** Staff throw pieces away: one adjustment from the newest lot that holds them. */
  async discard(itemId: string, pieces: number, reason: "waste" | "damage") {
    const { stock, position } = await this.#position(itemId);
    const lot = [...stock.lots]
      .reverse()
      .find(
        (candidate) =>
          candidate.inventoryItemId === itemId &&
          candidate.locationId === LOCATION &&
          candidate.remainingQuantity.amount >= pieces &&
          candidate.lifecycle.state === "available",
      );
    expectApplied(
      await required(
        this.client.reconcileInventory(
          commerceCommandInput(
            parseReconcileInventoryCommand({
              schemaVersion: "commerce.reconcile-inventory.v1",
              organisationId,
              merchantId,
              expectedMerchantRevision: stock.commerce.merchantRevision,
              inventoryPositionId: position.id,
              inventoryPositionRevision: position.revision,
              target:
                lot === undefined
                  ? { kind: "aggregate" }
                  : { kind: "lot", lotId: lot.id, lotRevision: lot.revision },
              change: {
                kind: "adjustment",
                direction: "decrease",
                quantity: { amount: pieces, scale: 0, unit: "each" },
                reason,
                explanation: "Left on the counter at close",
              },
              requestedAt: this.now(),
              idempotencyKey: `discard_${(this.#step += 1)}`,
              actionNonce: `inventory_reconciliation:discard_${this.#step}`,
            }),
          ),
        ),
      ),
    );
  }

  async markSoldOut(variantId: string): Promise<void> {
    expectApplied(
      await required(
        this.client.markSoldOut({
          ...(await this.#base(`mark_${variantId}`)),
          locationId: LOCATION,
          variantId,
          mark: { kind: "today", timeZone: TIME_ZONE },
        }),
      ),
    );
  }

  async ask(askId: string, variantId: string) {
    return this.#result(
      this.client.recordSellOutAsk({
        ...(await this.#base(`ask_${askId}`)),
        ask: {
          kind: "asked",
          askId,
          locationId: LOCATION,
          variantId,
          source: "counter",
        },
      }),
    );
  }

  async withdraw(askId: string) {
    return this.#result(
      this.client.recordSellOutAsk({
        ...(await this.#base(`withdraw_${askId}`)),
        ask: { kind: "withdrawn", askId },
      }),
    );
  }

  async #result(pending: ReturnType<CommerceAdminClient["recordSellOutAsk"]>) {
    const result = await pending;
    if (result.ok) return result.value;
    if (result.error.kind === "rejected")
      return { outcome: "rejected" as const, error: result.error.error };
    throw new Error(result.error.message);
  }
}

function expectApplied(result: Readonly<{ outcome: string }>): void {
  if (result.outcome !== "applied")
    throw new Error(`Not applied: ${JSON.stringify(result)}`);
}

/** A Tokyo wall-clock time as a UTC instant. Tokyo has no clock changes. */
function localInstant(date: string, time: string): string {
  return new Date(
    Date.parse(`${date}T${time}:00.000Z`) - 9 * 60 * 60_000,
  ).toISOString();
}

/** The window of one local day. */
function dayWindow(date: string): Readonly<{ start: string; end: string }> {
  return {
    start: localInstant(date, "00:00"),
    end: localInstant(shiftDate(date, 1), "00:00"),
  };
}

function halfHourOf(time: string): number {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return Math.floor((hours * 60 + minutes) / 30);
}

function total(counts: readonly number[]): number {
  return counts.reduce((sum, count) => sum + count, 0);
}

function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

function clockAt(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
