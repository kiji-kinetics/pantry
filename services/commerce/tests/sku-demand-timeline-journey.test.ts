// Plan 107 phase 1A (spec section 14): per-SKU demand timeline of one location
// across two locations, POS + online channels, a cancelled order, an 8-week
// Saturday history (matching Plan 106 phase 2 D6 product curves) and a DST
// spring-forward boundary (`America/New_York`, 2026-03-08).
//
// Set SKU_DEMAND_TIMELINE_ARTIFACT_DIR to write the deterministic JSON
// artifact.
import {
  commerceCommandInput,
  type CommerceAdminClient,
} from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import {
  Buyer,
  CHANNEL,
  LOCATION,
  catalogLine,
  jpy,
  merchantId,
  organisationId,
  required,
  startBackend,
  writeEvidence,
} from "./journey-support.ts";
import { copyPastSales } from "./fixture-worker/journeys/past-sales-fixture.ts";
import { RegisterDesk, publishMenuRegister } from "./register-desk.ts";

const TIME_ZONE = "America/New_York";
const BRANCH_B = "location_branch_b";
const BRANCH_B_VARIANT = "variant_branch_b_canele";
const COOKIE_ENTRY = "menu_entry_matcha_cookie";
const COOKIE_VARIANT = "variant_matcha_cookie";
const COOKIE_ITEM = "inventory_matcha_cookie";
const TEA_ENTRY = "menu_entry_ginger_milk_tea";
const TEA_VARIANT = "variant_ginger_milk_tea";
const SENCHA_VARIANT = "variant_tea_small_sencha";
const LOTS_EXPIRE = "2036-08-21T00:00:00.000Z";

it(
  "reads per-SKU demand buckets and exact anonymized arrivals across two locations and DST",
  { timeout: 180_000 },
  skuDemandTimelineJourney,
);

async function skuDemandTimelineJourney(): Promise<void> {
  // 2026-01-17 08:00 EST (UTC-5) — 7 Saturdays before 2026-03-07.
  let clock = Date.parse("2026-01-17T13:00:00.000Z");
  const now = (): string => new Date(clock).toISOString();
  const backend = await startBackend({ now });

  try {
    const desk = new RegisterDesk(backend.admin, "sku_demand");
    await desk.createTea();
    await publishMenuRegister(backend.admin, {
      expectedRevision: null,
      cashEnabled: true,
      publishedAt: now(),
    });
    await createSecondLocation(backend.admin, now());
    await receiveCookies(backend.admin, now(), 50);
    await receiveTeaInputs(backend.admin, now(), 20);

    // 1. Seed 7 prior Saturdays (2026-01-17 .. 2026-02-28) at 09:10 EST (14:10Z)
    //    so the 57-day window holds 8 Saturdays for Plan 106 phase 2 D6 curves.
    clock = Date.parse("2026-01-17T14:10:00.000Z");
    const firstHistory = await desk.ring(COOKIE_ENTRY, 2);
    await desk.payCash(firstHistory);
    const priorSaturdays = [
      "2026-01-24T14:10:00.000Z",
      "2026-01-31T14:10:00.000Z",
      "2026-02-07T14:10:00.000Z",
      "2026-02-14T14:10:00.000Z",
      "2026-02-21T14:10:00.000Z",
      "2026-02-28T14:10:00.000Z",
    ];
    copyPastSales(
      backend.database,
      merchantId,
      firstHistory.orderId,
      priorSaturdays,
    );

    // 2. Saturday 2026-03-07 (EST = UTC-5): two POS cookie orders inside the
    //    same 09:00–09:30 bucket (09:05 & 09:20), one POS tea order (09:15),
    //    one online pickup order (09:18) and one cancelled online order (09:22).
    clock = Date.parse("2026-03-07T14:05:00.000Z");
    const satCookieA = await desk.ring(COOKIE_ENTRY, 2);
    await desk.payCash(satCookieA);

    clock = Date.parse("2026-03-07T14:15:00.000Z");
    const satTea = await desk.ring(TEA_ENTRY, 1);
    await desk.payCash(satTea);

    clock = Date.parse("2026-03-07T14:18:00.000Z");
    const onlineBuyer = await Buyer.start(backend.buyer, "sku_demand_online");
    const onlineQuote = await onlineBuyer.tryQuote([
      { ...catalogLine(SENCHA_VARIANT), quantity: 2 },
    ]);
    if (onlineQuote.kind !== "quoted") throw new Error("Online quote failed");
    const onlineOrderId = await onlineBuyer.pay(onlineQuote.checkout);

    clock = Date.parse("2026-03-07T14:20:00.000Z");
    const satCookieB = await desk.ring(COOKIE_ENTRY, 3);
    await desk.payCash(satCookieB);

    clock = Date.parse("2026-03-07T14:22:00.000Z");
    const cancelledBuyer = await Buyer.start(
      backend.buyer,
      "sku_demand_cancelled",
    );
    const cancelQuote = await cancelledBuyer.tryQuote([
      { ...catalogLine(SENCHA_VARIANT), quantity: 4 },
    ]);
    if (cancelQuote.kind !== "quoted")
      throw new Error("Cancelled quote failed");
    const cancelledOrderId = await cancelledBuyer.pay(cancelQuote.checkout);
    await cancelOrder(backend.admin, cancelledOrderId, now());

    // 3. A real POS sale at BRANCH_B on the same Saturday morning (09:12 EST)
    //    must appear only for BRANCH_B and never bleed into LOCATION.
    clock = Date.parse("2026-03-07T14:12:00.000Z");
    const branchBOrderId = await sellAtBranchB(backend.admin, now());

    // 4. Sunday 2026-03-08 (EDT = UTC-4, after 02:00 -> 03:00 spring-forward):
    //    09:15 local time is now 13:15Z (one UTC hour earlier than EST).
    clock = Date.parse("2026-03-08T13:15:00.000Z");
    const sunCookie = await desk.ring(COOKIE_ENTRY, 4);
    await desk.payCash(sunCookie);

    const window57Start = "2026-01-13T05:00:00.000Z";
    const window57End = "2026-03-10T04:00:00.000Z";

    // A. Default 30-minute buckets across 8 Saturdays + DST transition.
    const buckets30 = await required(
      backend.admin.readSkuDemandTimeline(merchantId, {
        locationId: LOCATION,
        timeZone: TIME_ZONE,
        start: window57Start,
        end: window57End,
      }),
    );
    expect(buckets30.mode).toBe("buckets");
    if (buckets30.mode !== "buckets") throw new Error("Expected buckets mode");
    expect(buckets30.bucketMinutes).toBe(30);
    expect(buckets30.truncated).toBe(false);
    expect(buckets30.ordersWithoutLocation).toBe(0);

    // 8 distinct Saturdays for matcha_cookie (Plan 106 phase 2 D6 curve input).
    const saturdayCookies = buckets30.buckets.filter(
      (row) => row.weekday === 6 && row.variantId === COOKIE_VARIANT,
    );
    expect(saturdayCookies).toHaveLength(8);
    const mar7Cookie = saturdayCookies.find(
      (row) => row.localDate === "2026-03-07",
    );
    expect(mar7Cookie).toEqual({
      localDate: "2026-03-07",
      weekday: 6,
      bucketStartMinute: 540, // 09:00 EST
      variantId: COOKIE_VARIANT,
      channel: "point_of_sale",
      units: 5, // 2 + 3 pieces
      orders: 2, // 2 distinct POS orders
    });

    // Online pickup at LOCATION appears; cancelled order (4 units) is excluded.
    const mar7Sencha = buckets30.buckets.filter(
      (row) =>
        row.localDate === "2026-03-07" && row.variantId === SENCHA_VARIANT,
    );
    expect(mar7Sencha).toEqual([
      {
        localDate: "2026-03-07",
        weekday: 6,
        bucketStartMinute: 540,
        variantId: SENCHA_VARIANT,
        channel: "online",
        units: 2,
        orders: 1,
      },
    ]);

    // Sunday 2026-03-08 09:15 EDT (13:15Z) maps to local 09:00 (minute 540).
    const sunRow = buckets30.buckets.find(
      (row) =>
        row.localDate === "2026-03-08" && row.variantId === COOKIE_VARIANT,
    );
    expect(sunRow).toEqual({
      localDate: "2026-03-08",
      weekday: 0,
      bucketStartMinute: 540, // 09:00 EDT after spring-forward
      variantId: COOKIE_VARIANT,
      channel: "point_of_sale",
      units: 4,
      orders: 1,
    });

    // B. 15-minute buckets split Saturday 09:05 (540) and 09:20 (555).
    const buckets15 = await required(
      backend.admin.readSkuDemandTimeline(merchantId, {
        mode: "buckets",
        locationId: LOCATION,
        timeZone: TIME_ZONE,
        start: "2026-03-07T05:00:00.000Z",
        end: "2026-03-08T05:00:00.000Z",
        bucketMinutes: 15,
      }),
    );
    expect(buckets15.mode).toBe("buckets");
    if (buckets15.mode !== "buckets") throw new Error("Expected buckets mode");
    expect(
      buckets15.buckets
        .filter((row) => row.variantId === COOKIE_VARIANT)
        .map((row) => ({
          minute: row.bucketStartMinute,
          units: row.units,
          orders: row.orders,
        })),
    ).toEqual([
      { minute: 540, units: 2, orders: 1 },
      { minute: 555, units: 3, orders: 1 },
    ]);

    // C. Location isolation: BRANCH_B sees only its own 1 POS sale.
    const branchBBuckets = await required(
      backend.admin.readSkuDemandTimeline(merchantId, {
        mode: "buckets",
        locationId: BRANCH_B,
        timeZone: TIME_ZONE,
        start: "2026-03-07T05:00:00.000Z",
        end: "2026-03-09T04:00:00.000Z",
        bucketMinutes: 60,
      }),
    );
    expect(branchBBuckets.mode).toBe("buckets");
    if (branchBBuckets.mode !== "buckets")
      throw new Error("Expected buckets mode");
    expect(branchBBuckets.buckets).toEqual([
      {
        localDate: "2026-03-07",
        weekday: 6,
        bucketStartMinute: 540,
        variantId: BRANCH_B_VARIANT,
        channel: "point_of_sale",
        units: 1,
        orders: 1,
      },
    ]);

    // D. Exact anonymized replay mode across Saturday + Sunday DST (47 hours).
    const exactStart = "2026-03-07T05:00:00.000Z";
    const exactEnd = "2026-03-09T04:00:00.000Z";
    const exact = await required(
      backend.admin.readSkuDemandTimeline(merchantId, {
        mode: "exact",
        locationId: LOCATION,
        timeZone: TIME_ZONE,
        start: exactStart,
        end: exactEnd,
      }),
    );
    expect(exact.mode).toBe("exact");
    if (exact.mode !== "exact") throw new Error("Expected exact mode");
    expect(exact.arrivals).toEqual([
      {
        offsetSeconds: 9 * 3600 + 5 * 60,
        variantId: COOKIE_VARIANT,
        channel: "point_of_sale",
        units: 2,
        orders: 1,
      },
      {
        offsetSeconds: 9 * 3600 + 15 * 60,
        variantId: TEA_VARIANT,
        channel: "point_of_sale",
        units: 1,
        orders: 1,
      },
      {
        offsetSeconds: 9 * 3600 + 18 * 60,
        variantId: SENCHA_VARIANT,
        channel: "online",
        units: 2,
        orders: 1,
      },
      {
        offsetSeconds: 9 * 3600 + 20 * 60,
        variantId: COOKIE_VARIANT,
        channel: "point_of_sale",
        units: 3,
        orders: 1,
      },
      {
        // Sunday 09:15 EDT is 32h 15m after Saturday 00:00 EST (23h Saturday + 9h15m).
        offsetSeconds: 32 * 3600 + 15 * 60,
        variantId: COOKIE_VARIANT,
        channel: "point_of_sale",
        units: 4,
        orders: 1,
      },
    ]);

    // Zero orderId or buyer strings in serialized JSON.
    const serialized = JSON.stringify({ buckets30, exact });
    for (const secret of [
      satCookieA.orderId,
      satCookieB.orderId,
      satTea.orderId,
      sunCookie.orderId,
      onlineOrderId,
      cancelledOrderId,
      branchBOrderId,
      "sku_demand_online",
      "sku_demand_cancelled",
    ])
      expect(serialized).not.toContain(secret);

    // E. Refusal boundaries.
    const tooWideBuckets = await backend.admin.readSkuDemandTimeline(
      merchantId,
      {
        mode: "buckets",
        locationId: LOCATION,
        timeZone: TIME_ZONE,
        start: "2026-01-01T00:00:00.000Z",
        end: "2026-03-10T00:00:00.000Z", // 68 days > 57
      },
    );
    expect(tooWideBuckets.ok).toBe(false);

    const tooWideExact = await backend.admin.readSkuDemandTimeline(merchantId, {
      mode: "exact",
      locationId: LOCATION,
      timeZone: TIME_ZONE,
      start: "2026-03-07T00:00:00.000Z",
      end: "2026-03-09T01:00:00.000Z", // 49 hours > 48
    });
    expect(tooWideExact.ok).toBe(false);

    const badTimeZone = await backend.admin.readSkuDemandTimeline(merchantId, {
      locationId: LOCATION,
      timeZone: "Mars/Olympus",
      start: exactStart,
      end: exactEnd,
    });
    expect(badTimeZone.ok).toBe(false);

    const unknownLocation = await backend.admin.readSkuDemandTimeline(
      merchantId,
      {
        locationId: "location_does_not_exist",
        timeZone: TIME_ZONE,
        start: exactStart,
        end: exactEnd,
      },
    );
    expect(unknownLocation.ok).toBe(false);

    writeEvidence("SKU_DEMAND_TIMELINE_ARTIFACT_DIR", "sku-demand-timeline", {
      buckets30: buckets30.buckets,
      buckets15: buckets15.buckets,
      branchB: branchBBuckets.buckets,
      exact: exact.arrivals,
    });
  } finally {
    backend.close();
  }
}

async function createSecondLocation(
  admin: CommerceAdminClient,
  at: string,
): Promise<void> {
  const rev = await required(admin.readMerchantRevision(merchantId));
  const created = await required(
    admin.createLocation(
      commerceCommandInput({
        schemaVersion: "commerce.create-location.v1" as const,
        merchantId,
        expectedMerchantRevision: rev.merchantRevision,
        idempotencyKey: "sku_demand_create_branch_b",
        requestedAt: at,
        location: {
          id: BRANCH_B,
          revision: 1,
          name: "Branch B",
          kind: "store" as const,
          lifecycle: { state: "active" as const, activeAt: at },
          occurredAt: at,
        },
      }),
    ),
  );
  expect(created.outcome).toBe("applied");
}

async function sellAtBranchB(
  admin: CommerceAdminClient,
  at: string,
): Promise<string> {
  const rev0 = await required(admin.readMerchantRevision(merchantId));
  const listed = await required(
    admin.placeChannelListing({
      merchantId,
      expectedMerchantRevision: rev0.merchantRevision,
      idempotencyKey: "sku_demand_list_branch_b",
      salesChannelId: CHANNEL,
      catalog: {
        kind: "new_product",
        product: {
          id: "product_branch_b_canele",
          revision: 1,
          title: "Branch B canele",
          description: "Baked at Branch B.",
          handle: null,
          productType: "",
          vendor: "",
          tags: [],
          status: "active",
          occurredAt: at,
        },
        variant: {
          id: BRANCH_B_VARIANT,
          productId: "product_branch_b_canele",
          revision: 1,
          sku: "BRANCH-B-CANELE",
          title: "Canele",
          options: [],
          media: [],
          barcode: null,
          status: "active",
          occurredAt: at,
        },
        consumptionPlan: {
          consumptionPlanId: "plan_branch_b_canele",
          variantId: BRANCH_B_VARIANT,
          revision: 1,
          scope: { kind: "location", locationId: BRANCH_B },
          mode: {
            kind: "direct",
            components: [
              {
                inventoryItemId: "inventory_tea_tin",
                quantity: { amount: 1, scale: 0, unit: "each" },
              },
            ],
            commitOn: "fulfillment_completed",
          },
          lifecycle: "active",
        },
      },
      offer: {
        id: "offer_branch_b_canele",
        revision: 1,
        variantId: BRANCH_B_VARIANT,
        salesChannelId: CHANNEL,
        price: jpy(450),
        compareAtPrice: null,
        availability: { state: "available" },
        lifecycle: { state: "listed", listedAt: at },
        occurredAt: at,
      },
    }),
  );
  if (listed.outcome !== "applied")
    throw new Error(`Branch B listing failed: ${JSON.stringify(listed)}`);

  const revPos = await required(admin.readMerchantRevision(merchantId));
  const opened = await required(
    admin.openInventoryPosition({
      merchantId,
      expectedMerchantRevision: revPos.merchantRevision,
      idempotencyKey: "sku_demand_branch_b_pos",
      inventoryPositionId: "position_tea_tin_branch_b",
      inventoryItemId: "inventory_tea_tin",
      inventoryItemRevision: 1,
      locationId: BRANCH_B,
      locationRevision: 1,
    }),
  );
  if (opened.outcome !== "applied")
    throw new Error(`Branch B position failed: ${JSON.stringify(opened)}`);
  const revRec = await required(admin.readMerchantRevision(merchantId));
  const rec = await required(
    admin.receiveInventory({
      merchantId,
      expectedMerchantRevision: revRec.merchantRevision,
      idempotencyKey: "sku_demand_branch_b_receive",
      purchase: { kind: "unlinked" },
      receiptId: "receipt_branch_b_stock",
      receiptLineId: "line_branch_b_stock",
      inventoryItemId: "inventory_tea_tin",
      inventoryItemRevision: 1,
      inventoryPositionId: "position_tea_tin_branch_b",
      inventoryPositionRevision: 1,
      locationId: BRANCH_B,
      receivedQuantity: { amount: 5, scale: 0, unit: "each" },
      lot: { kind: "not_tracked" },
      receivedAt: at,
    }),
  );
  if (rec.outcome !== "applied")
    throw new Error(`Branch B receive failed: ${JSON.stringify(rec)}`);

  await required(
    admin.publishPointOfSaleConfiguration({
      schemaVersion: "commerce.publish-point-of-sale-configuration.v1",
      merchantId,
      expectedRevision: null,
      publishedAt: at,
      publishedBy: "operator_manager",
      configuration: {
        configurationId: "pos_configuration_branch_b",
        organisationId,
        pantryLocationId: BRANCH_B,
        salesChannelId: CHANNEL,
        currency: "JPY",
        supportedItems: [
          { variantId: BRANCH_B_VARIANT, maxQuantityPerLine: 10 },
        ],
        cashEnabled: true,
        quoteTtlSeconds: 900,
        tax: { kind: "percentage", basisPoints: 1_000, inclusion: "included" },
        pickupReadyLeadTimeSeconds: 0,
        afterSalePolicy: {
          cancellationPolicyId: "cancellation_counter",
          refundPolicyId: "refund_counter",
          refundGovernance: { kind: "approval_required" },
        },
        presentationPolicy: {
          locale: "ja-JP",
          merchantDisplayName: "Kiji Patisserie Branch B",
          termsPolicyId: "terms_counter",
          privacyPolicyId: "privacy_counter",
          supportContact: "support@example.test",
        },
      },
    }),
  );
  const rev1 = await required(admin.readMerchantRevision(merchantId));
  const checkoutId = "checkout_branch_b_1";
  const orderId = "order_branch_b_1";
  const rung = await required(
    admin.createInPersonCheckout({
      merchantId,
      expectedMerchantRevision: rev1.merchantRevision,
      idempotencyKey: "sku_demand_branch_b_ring",
      pantryLocationId: BRANCH_B,
      posConfigurationRevision: 1,
      operatorIdentity: "operator_barista",
      terminalAssignmentRevision: null,
      buyer: { kind: "anonymous" },
      checkoutId,
      lines: [
        {
          cartLineId: "cart_branch_b_1",
          checkoutLineId: "line_branch_b_1",
          source: { kind: "catalog", variantId: BRANCH_B_VARIANT },
          quantity: { amount: 1, scale: 0, unit: "each" },
        },
      ],
    }),
  );
  if (rung.outcome !== "applied")
    throw new Error(`Branch B checkout failed: ${JSON.stringify(rung)}`);
  const sale = await required(admin.readCounterSale(merchantId, checkoutId));
  const rev2 = await required(admin.readMerchantRevision(merchantId));
  const paid = await required(
    admin.recordCounterCashPayment({
      merchantId,
      expectedMerchantRevision: rev2.merchantRevision,
      idempotencyKey: "sku_demand_branch_b_cash",
      checkoutId,
      checkoutRevision: sale.checkout.revision,
      quoteDigest: sale.checkout.lifecycle.quote.quoteDigest,
      orderId,
      paymentId: "payment_branch_b_1",
      fulfillmentId: "fulfillment_branch_b_1",
      cashReceived: jpy(sale.checkout.lifecycle.quote.totals.total.amountMinor),
    }),
  );
  if (paid.outcome !== "applied")
    throw new Error(`Branch B cash failed: ${JSON.stringify(paid)}`);
  return orderId;
}

async function receiveCookies(
  admin: CommerceAdminClient,
  at: string,
  pieces: number,
): Promise<void> {
  await receiveItem(admin, at, COOKIE_ITEM, pieces, 0, "cookies");
}

async function receiveTeaInputs(
  admin: CommerceAdminClient,
  at: string,
  servings: number,
): Promise<void> {
  const stock = await required(admin.readStockSnapshot(merchantId));
  const recipe = stock.foodService.resources.recipeRevisions.find(
    (candidate) => candidate.recipeId === "recipe_ginger_milk_tea",
  );
  if (recipe === undefined) throw new Error("No tea recipe");
  for (const input of recipe.inputs)
    await receiveItem(
      admin,
      at,
      input.inventoryItemId,
      input.quantity.amount * servings,
      input.quantity.scale,
      "tea",
    );
}

async function receiveItem(
  admin: CommerceAdminClient,
  at: string,
  itemId: string,
  amount: number,
  scale: number,
  tag: string,
): Promise<void> {
  const stock = await required(admin.readStockSnapshot(merchantId));
  const item = stock.commerce.resources.inventoryItems.find(
    (candidate) => candidate.id === itemId,
  );
  const position = stock.commerce.resources.inventoryPositions.find(
    (candidate) =>
      candidate.inventoryItemId === itemId && candidate.locationId === LOCATION,
  );
  if (item === undefined || position === undefined)
    throw new Error(`Missing stock position for ${itemId}`);
  const result = await required(
    admin.receiveInventory({
      merchantId,
      expectedMerchantRevision: stock.commerce.merchantRevision,
      idempotencyKey: `sku_demand_receive_${tag}_${itemId}`,
      purchase: { kind: "unlinked" },
      receiptId: `receipt_sku_demand_${tag}_${itemId}`,
      receiptLineId: `line_sku_demand_${tag}_${itemId}`,
      inventoryItemId: item.id,
      inventoryItemRevision: item.revision,
      inventoryPositionId: position.id,
      inventoryPositionRevision: position.revision,
      locationId: LOCATION,
      receivedQuantity: { amount, scale, unit: item.baseUnit },
      lot:
        item.tracking.kind === "aggregate"
          ? { kind: "not_tracked" }
          : {
              kind: "tracked",
              lotId: `lot_sku_demand_${tag}_${itemId}`,
              lotCode: `sku-${tag}-${itemId}`,
              expiry: { kind: "expires", expiresAt: LOTS_EXPIRE },
            },
      receivedAt: at,
    }),
  );
  if (result.outcome !== "applied")
    throw new Error(`Receive ${itemId} failed: ${JSON.stringify(result)}`);
}

async function cancelOrder(
  admin: CommerceAdminClient,
  orderId: string,
  at: string,
): Promise<void> {
  const record = await required(admin.readOrderRecord(merchantId, orderId));
  const [payment] = record.payments;
  const [fulfillment] = record.fulfillments;
  if (payment === undefined || fulfillment === undefined)
    throw new Error(`Incomplete order ${orderId}`);
  const rev = await required(admin.readMerchantRevision(merchantId));
  const cancelled = await required(
    admin.cancelOrder(
      commerceCommandInput({
        schemaVersion: "commerce.cancel-order.v1",
        merchantId,
        expectedMerchantRevision: rev.merchantRevision,
        idempotencyKey: `sku_demand_cancel_${orderId}`,
        requestedAt: at,
        orderId,
        orderRevision: record.order.revision,
        paymentId: payment.id,
        paymentRevision: payment.revision,
        fulfillmentId: fulfillment.id,
        fulfillmentRevision: fulfillment.revision,
        refundAttemptId: `refund_cancel_${orderId}`,
        reason: "Buyer changed plans",
      }),
    ),
  );
  expect(cancelled.outcome).toBe("applied");
}
