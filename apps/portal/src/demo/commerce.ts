import { COMMERCE_DELIVERY_SCHEDULE_DEFAULT } from "@kiji-kinetics/commerce-contracts/records/api-delivery-schedule";
import { NOSHI_OMOTEGAKI, NOSHI_WORDS } from "@kiji-kinetics/commerce-client";
import type {
  BankPayoutsWindow,
  OrderGiftView,
  OrderPackingSlip,
  ShopDiscount,
  OrderTimesWindow,
  PaymentsDay,
  PaymentStep,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";

import {
  isRead,
  ok,
  windowOf,
  type DemoArea,
  type DemoRequest,
} from "./answers";
import { localText } from "./language";
import { ARCHIVED, ITEMS, NOT_COUNTED, NOT_TRACKED } from "./catalogue";
import { DAY, HOUR, iso, localDay, MINUTE, startOfLocalDay } from "./clock";
import {
  collection,
  publishedResources,
  supplierEntities,
  supplierPayouts,
} from "./purchasing";
import type { Sale } from "./generate/orders";
import { demoText } from "./language";
import { salesBetween, salesTimeline } from "./sales";
import { DEMO_BAKER, DEMO_PERSON, fulfillmentOf, type DemoShop } from "./shop";
import { ORGANISATION_ID, ORGANISATION_NAME } from "./workspace";

/* Orders, payments, payouts and the commerce graph of the demo shop. */

const TEXT = demoText(
  defineMessages({
    en: { order: (code: string) => `Order ${code}` },
    ja: { order: (code) => `注文 ${code}` },
  }),
);

/** The order reads give the 200 newest orders, as the engine does. */
const ORDER_LIMIT = 200;
const YEN = "JPY";

function yen(amountMinor: number): Readonly<{
  amountMinor: number;
  currency: string;
}> {
  return { amountMinor, currency: YEN };
}

function salesOf(request: DemoRequest): readonly Sale[] {
  const { from, to } = windowOf(request.query);
  return salesBetween(from, to, request.shop.added);
}

function orderTimes(request: DemoRequest): OrderTimesWindow {
  const sales = [...salesOf(request)].reverse();
  return {
    truncated: sales.length > ORDER_LIMIT,
    orders: sales.slice(0, ORDER_LIMIT).map((sale) => {
      const stage = request.shop.stageOf(sale);
      return {
        orderId: sale.orderId,
        code: sale.code,
        channel: sale.online ? "online" : "counter",
        amount: yen(sale.amountMinor),
        placedAt: iso(sale.at),
        expectedBy: iso(sale.at + (sale.online ? 20 : 10) * MINUTE),
        stage: stage.stage,
        stageAt: stage.at === null ? null : iso(stage.at),
        lines: sale.lines.map((line) => ({
          title: line.item.title,
          quantity: line.quantity,
          image: line.item.image,
        })),
      };
    }),
  };
}

function paymentLines(sale: Sale): PaymentStep["lines"] {
  return sale.lines.map((line) => ({
    title: line.item.title,
    quantity: line.quantity,
  }));
}

/** One online payment in 24 is declined, and the buyer pays a minute later. */
function paymentSteps(sale: Sale, index: number): readonly PaymentStep[] {
  if (sale.method === "cash") return [];
  const base = {
    channel: sale.online ? ("online" as const) : ("counter" as const),
    amount: yen(sale.amountMinor),
    ...(sale.online ? { method: "card" } : {}),
    lines: paymentLines(sale),
  };
  const declined = sale.online && index % 24 === 5;
  const declinedId = `attempt_declined_${sale.orderId}`;
  const steps: PaymentStep[] = [];
  if (declined)
    steps.push({
      ...base,
      paymentAttemptId: declinedId,
      follows: null,
      at: iso(sale.at - 2 * MINUTE),
      state: "declined",
      reasonCode: "card_declined",
      orderCode: null,
    });
  steps.push({
    ...base,
    paymentAttemptId: `attempt_${sale.orderId}`,
    follows: declined ? declinedId : null,
    at: iso(sale.at),
    state: "paid",
    reasonCode: null,
    orderCode: sale.code,
  });
  return steps;
}

function paymentsDay(request: DemoRequest): PaymentsDay {
  const steps = salesOf(request).flatMap(paymentSteps).reverse();
  return {
    truncated: steps.length > ORDER_LIMIT,
    steps: steps.slice(0, ORDER_LIMIT),
    waiting: request.shop.unpaid.map((checkout) => ({
      paymentAttemptId: checkout.paymentAttemptId,
      method: "konbini",
      amount: yen(checkout.item.priceMinor * checkout.quantity),
      payBy: iso(checkout.payBy),
      lines: [{ title: checkout.item.title, quantity: checkout.quantity }],
    })),
  };
}

/** What the card sales of a day pay out, after the provider's fee. */
function cardTakings(dayStart: number): number {
  const total = salesBetween(dayStart, dayStart + DAY, [])
    .filter((sale) => sale.method !== "cash")
    .reduce((sum, sale) => sum + sale.amountMinor, 0);
  return Math.round(total * 0.964);
}

/** The discounts of the demo: a seasonal code, an offer and an old code. */
function demoDiscounts(now: number): readonly ShopDiscount[] {
  const DAY = 86_400_000;
  const discount = {
    revision: 1,
    productIds: null,
    minimumSubtotalMinor: null,
    endsAt: null,
    usageLimit: null,
    oncePerCustomer: false,
  };
  return [
    {
      ...discount,
      discountId: "discount_demo_season",
      title: localText("Year-end gifts", "お歳暮ギフト"),
      code: "WINTER10",
      offer: { kind: "percent", percent: 10 },
      startsAt: iso(now - 6 * DAY),
      endsAt: iso(now + 12 * DAY),
      usageLimit: 100,
      oncePerCustomer: true,
      state: "active",
      redeemed: 23,
    },
    {
      ...discount,
      discountId: "discount_demo_shipping",
      title: localText("Free shipping", "送料無料"),
      code: null,
      offer: { kind: "free_shipping" },
      minimumSubtotalMinor: 8_000,
      startsAt: iso(now - 40 * DAY),
      state: "active",
      redeemed: 41,
    },
    {
      ...discount,
      discountId: "discount_demo_opening",
      title: localText("Opening week", "オープン記念"),
      code: "HELLO500",
      offer: { kind: "amount", amountMinor: 500 },
      startsAt: iso(now - 90 * DAY),
      state: "off",
      redeemed: 64,
    },
  ];
}

function bankPayouts(query: URLSearchParams): BankPayoutsWindow {
  const today = startOfLocalDay(Date.now());
  const payouts: BankPayoutsWindow["payouts"][number][] = [];
  // Each day's sales arrive three days later at Square.
  for (let back = 45; back >= 1; back -= 1) {
    const day = startOfLocalDay(today - back * DAY + 12 * HOUR);
    const arrival = startOfLocalDay(day + 3 * DAY + 12 * HOUR);
    payouts.push({
      provider: "square",
      payoutId: `payout_square_${localDay(day)}`,
      amount: yen(cardTakings(day)),
      status: arrival <= today ? "arrived" : "on_its_way",
      arrivalDate: localDay(arrival),
      sentAt: iso(day + 2 * DAY),
      sales: { from: iso(day), to: iso(day + DAY) },
    });
  }
  const from = query.get("from") ?? "";
  const to = query.get("to") ?? "9999";
  return {
    sources: [{ provider: "square", state: "read" }],
    truncated: false,
    payouts: payouts.filter(
      (payout) => payout.arrivalDate >= from && payout.arrivalDate < to,
    ),
  };
}

type Attribute = Readonly<{ attributeId: string; value: unknown }>;

function entity(
  typeId: string,
  entityId: string,
  displayName: string,
  at: number,
  attributes: readonly Attribute[],
): object {
  const observedAt = iso(Date.now());
  return {
    reference: { origin: "system", typeId, entityId },
    revision: 3,
    displayName,
    attributes: attributes.map(({ attributeId, value }) => ({
      attributeId,
      scope: { kind: "system", entityTypeId: typeId, schemaRevision: 1 },
      definitionRevision: 1,
      sensitivity: "internal",
      value,
    })),
    provenance: {
      organisationId: ORGANISATION_ID,
      integrationAccountId: "intacc_commerce",
      source: "commerce",
      resourceType: typeId === "order" ? "commerce_order" : typeId,
      resourceId: entityId,
      revision: 3,
      occurredAt: iso(at),
      observedAt,
    },
    freshness: { state: "current", observedAt },
  };
}

/** The gift of an order as the engine's order record has it (Plan 190). */
function giftAttributes(gift: OrderGiftView | undefined): readonly Attribute[] {
  if (gift === undefined) return [];
  const text = (attributeId: string, value: string | null | undefined) =>
    value == null
      ? []
      : [{ attributeId, value: { kind: "short_text", value } }];
  return [
    { attributeId: "gift", value: { kind: "boolean", value: true } },
    ...text("gift_message", gift.message),
    ...text(
      "gift_noshi",
      NOSHI_OMOTEGAKI.find(
        (code) => NOSHI_WORDS[code].ja === gift.noshi?.words,
      ),
    ),
    ...text("gift_noshi_name", gift.noshi?.name),
  ];
}

function orderEntity(shop: DemoShop, sale: Sale): object {
  const finished = shop.stageOf(sale).stage === "finished";
  return entity("order", sale.orderId, TEXT.order(sale.code), sale.at, [
    {
      attributeId: "placed_at",
      value: { kind: "timestamp", value: iso(sale.at) },
    },
    {
      attributeId: "total",
      value: { kind: "money", value: yen(sale.amountMinor) },
    },
    ...giftAttributes(shop.gifts.get(sale.orderId)),
    {
      attributeId: "lifecycle",
      value: {
        kind: "status",
        value: finished ? "fulfilled" : "fulfillment_pending",
      },
    },
  ]);
}

function orderEntities(shop: DemoShop): readonly object[] {
  return [...shop.salesToday()]
    .reverse()
    .map((sale) => orderEntity(shop, sale));
}

function openOrderEntities(shop: DemoShop): readonly object[] {
  return shop.open
    .filter((order) => order.stage !== "finished")
    .map((order) => orderEntity(shop, order.sale))
    .reverse();
}

function productEntities(): readonly object[] {
  return [...ITEMS, ...NOT_TRACKED, NOT_COUNTED, ...ARCHIVED].map((item) =>
    entity("product", item.productId, item.title, Date.now() - 30 * DAY, []),
  );
}

function itemEntities(): readonly object[] {
  return ITEMS.filter((item) => item.stocked).map((item) =>
    entity(
      "inventory_item",
      item.inventoryItemId,
      item.title,
      Date.now() - 30 * DAY,
      [],
    ),
  );
}

function graphResult(
  entities: readonly object[],
  rest: Readonly<{
    listEntries?: readonly object[];
    aggregations?: readonly object[];
  }> = {},
): object {
  return {
    result: {
      merchantRevision: 174,
      entities,
      relationships: [],
      listEntries: rest.listEntries ?? [],
      aggregations: rest.aggregations ?? [],
      nextCursor: null,
      provenance: [],
      freshness: [],
    },
  };
}

function graph(request: DemoRequest): object {
  const query = isRecord(request.body) ? request.body.query : null;
  if (!isRecord(query)) return graphResult([]);
  if (query.kind === "aggregation")
    return graphResult([], { aggregations: [{ kind: "count", value: "0" }] });
  if (
    query.kind === "commerce_list_page" ||
    query.kind === "saved_commerce_view"
  ) {
    const { entities, listEntries } = collection(query);
    return graphResult(entities, { listEntries });
  }
  const type = isRecord(query.entityTypeId) ? query.entityTypeId.typeId : null;
  const entities =
    query.kind === "relationship_traversal"
      ? [
          ...orderEntities(request.shop),
          ...productEntities(),
          ...supplierEntities(),
        ].filter((found) => namedIn(found, query.seeds))
      : type === "order"
        ? JSON.stringify(query.filter ?? null).includes("fulfilled")
          ? openOrderEntities(request.shop)
          : orderEntities(request.shop)
        : type === "product"
          ? productEntities()
          : type === "inventory_item"
            ? itemEntities()
            : [];
  const text =
    query.kind === "search" && typeof query.text === "string"
      ? query.text.toLowerCase()
      : "";
  return graphResult(
    entities.filter(
      (found) =>
        "displayName" in found &&
        String(found.displayName).toLowerCase().includes(text),
    ),
  );
}

function namedIn(found: object, seeds: unknown): boolean {
  if (!Array.isArray(seeds) || !("reference" in found)) return false;
  const { reference } = found;
  return seeds.some(
    (seed) =>
      isRecord(seed) &&
      isRecord(reference) &&
      seed.entityId === reference.entityId,
  );
}

function orderPayments(shop: DemoShop, orderId: string): object | null {
  const sale = shop.salesToday().find((found) => found.orderId === orderId);
  return sale === undefined
    ? null
    : {
        orderId,
        orderRevision: 1,
        payments: [
          {
            paymentId: `payment_${fulfillmentOf(sale)}`,
            method: sale.online ? "card" : null,
            state: "captured",
            amount: yen(sale.amountMinor),
            refundedMinor: 0,
            takesProviderRefundRecord: false,
          },
        ],
        providerRefunds: [],
      };
}

/** What goes into the box of one order; a gift has no price (Plan 190). */
function orderPackingSlip(
  shop: DemoShop,
  orderId: string,
): OrderPackingSlip | null {
  const sale = shop.salesToday().find((found) => found.orderId === orderId);
  if (sale === undefined) return null;
  const gift = shop.gifts.get(orderId) ?? null;
  const open = shop.open.find((order) => order.sale.orderId === orderId);
  return {
    orderId,
    code: sale.code,
    shopName: ORGANISATION_NAME,
    placedAt: iso(sale.at),
    handover: {
      kind: "pickup",
      at: iso(open?.expectedBy ?? sale.at + 10 * MINUTE),
    },
    lines: sale.lines.map((line) => ({
      title: line.item.title,
      quantity: line.quantity,
      choices: [...line.modifiers],
      price:
        gift === null
          ? {
              unit: yen(line.item.priceMinor),
              total: yen(line.item.priceMinor * line.quantity),
            }
          : null,
    })),
    totals:
      gift === null
        ? {
            subtotal: yen(sale.amountMinor),
            discount: yen(0),
            shipping: yen(0),
            // The prices of the demo include 8% tax.
            tax: yen(Math.floor((sale.amountMinor * 8) / 108)),
            total: yen(sale.amountMinor),
            taxIncluded: true,
          }
        : null,
    gift,
  };
}

/** What happened to one record: its changes, newest first. */
function activity(body: unknown): object {
  const resource = isRecord(body) ? body.resource : null;
  if (!isRecord(resource)) return { events: [], unsupportedSources: [] };
  const now = Date.now();
  const at = (hoursAgo: number): string => iso(now - hoursAgo * HOUR);
  return {
    events: [
      {
        kind: "commerce_receipt",
        resource,
        receiptId: "receipt_demo_price",
        outcome: "applied",
        occurredAt: at(3),
      },
      {
        kind: "approval",
        resource,
        approvalId: "approval_demo_price",
        state: "decided",
        occurredAt: at(3.1),
      },
      {
        kind: "proposal",
        resource,
        proposalId: "proposal_demo_price",
        state: "approval_requested",
        occurredAt: at(5),
      },
      {
        kind: "case",
        resource,
        caseId: "case_demo_price",
        state: "open",
        occurredAt: at(5.2),
      },
      {
        kind: "commerce_observation",
        resource,
        observationId: "observation_demo_stock",
        deliveryId: "delivery_demo_stock",
        merchantRevision: 171,
        occurredAt: at(26),
      },
      {
        kind: "commerce_observation",
        resource,
        observationId: "observation_demo_created",
        deliveryId: "delivery_demo_created",
        merchantRevision: 12,
        occurredAt: at(24 * 90),
      },
    ],
    unsupportedSources: [],
  };
}

export const commerceArea: DemoArea = (request) => {
  const { path, query, shop } = request;
  if (path === "/commerce/graph") return ok(graph(request));
  // The page sends the record of the activity in the body of a POST.
  if (path === "/commerce/graph/activity") return ok(activity(request.body));
  if (!isRead(request)) return null;
  switch (path) {
    case "/commerce/published-resources":
      return ok(publishedResources());
    case "/commerce/graph/changes":
      return ok({
        changes: {
          merchantRevision: 174,
          changes: [],
          nextCursor: null,
          hasMore: false,
        },
      });
    case "/commerce/order-times":
      return ok(orderTimes(request));
    case "/commerce/sales-timeline":
      return ok(salesTimeline(salesOf(request)));
    case "/commerce/payments":
      return ok(paymentsDay(request));
    case "/commerce/failed-payments":
      return ok({
        truncated: false,
        steps: salesOf(request)
          .map(paymentSteps)
          .filter((steps) => steps.length > 1)
          .flat()
          .reverse(),
      });
    case "/commerce/delivery-schedule":
      return ok({
        schedule: {
          revision: 1,
          policy: {
            ...COMMERCE_DELIVERY_SCHEDULE_DEFAULT,
            state: "on",
            shipDayCapacity: 20,
          },
        },
      });
    case "/commerce/shop-location":
      return ok({
        shopLocation: {
          revision: 1,
          location: {
            // No town has this name: the address is an example.
            address: localText(
              "Demo Pâtisserie\n1-2-3 Mihon-cho, Reino City\nMihon Building 1F",
              "例野市見本町1-2-3\n見本ビル 1階",
            ),
            position: null,
          },
        },
      });
    case "/commerce/discounts":
      return ok({ discounts: demoDiscounts(Date.now()) });
    case "/commerce/bank-payouts":
      return ok(bankPayouts(query));
    case "/commerce/needs-review":
      return ok({
        captures: [
          {
            paymentAttemptId: "attempt_demo_unplaced",
            revision: 1,
            amount: yen(7_200),
            providerPaymentReference: "example_payment",
            reason: "checkout_expired",
            openedAt: iso(Date.now() - 35 * MINUTE),
          },
        ],
        disputes: [],
      });
    case "/commerce/supplier-payouts":
      return ok(supplierPayouts(query));
    case "/members":
      return ok({
        members: [
          {
            kind: "active",
            userId: DEMO_PERSON.userId,
            personId: "person_demo_owner",
            role: "owner",
            email: DEMO_PERSON.email,
            displayName: DEMO_PERSON.displayName,
            createdAt: Date.now() - 200 * DAY,
          },
          {
            kind: "active",
            userId: DEMO_BAKER.userId,
            personId: "person_demo_baker",
            role: "operator",
            email: DEMO_BAKER.email,
            displayName: DEMO_BAKER.displayName,
            createdAt: Date.now() - 120 * DAY,
          },
        ],
      });
    case "/invitations":
      return ok({ invitations: [] });
    default: {
      const [, order, read] =
        /^\/commerce\/orders\/([^/]+)\/(payments|packing-slip)$/u.exec(path) ??
        [];
      if (order === undefined) return null;
      const orderId = decodeURIComponent(order);
      const answer =
        read === "payments"
          ? orderPayments(shop, orderId)
          : orderPackingSlip(shop, orderId);
      return answer === null ? null : ok(answer);
    }
  }
};
